"""Cross-implementation agreement.

The conformance suite proves this server obeys the protocol. It does not prove
the three implementations are *interchangeable*, because it matches signatures
and keys by shape — it has to, since both legitimately vary between servers with
different credentials or key generators.

Two things must match exactly for a client to presign against one server and
complete against another, which is the normal outcome of a blue-green deploy or
a load balancer in front of both. The expected values are produced by the
TypeScript implementation and asserted identically in the Go tests.
"""

from __future__ import annotations

import json
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from pushduck import Router, UploadConfig, generate_key, image  # noqa: E402
from pushduck.config import choose_part_size, MAX_PARTS, MIN_PART_SIZE  # noqa: E402
from pushduck.sign import presign  # noqa: E402

#: The instant the Go and TypeScript tests pin. A signature is scoped to its date.
FIXED_TIME = datetime(2026, 8, 11, 12, 0, 0, tzinfo=timezone.utc)


def fixed_config() -> UploadConfig:
    return UploadConfig(
        bucket="conformance-bucket",
        region="us-east-1",
        access_key_id="conformance-key",
        secret_access_key="conformance-secret",
        now=lambda: FIXED_TIME,
    )


class SignatureAgreement(unittest.TestCase):
    def test_matches_the_other_implementations(self) -> None:
        config = fixed_config()
        scheme, host, path = config.object_address("photo.jpg")

        url = presign(
            access_key_id=config.access_key_id,
            secret_access_key=config.secret_access_key,
            session_token=None,
            method="PUT",
            scheme=scheme,
            host=host,
            path=path,
            region=config.region,
            headers={"x-amz-acl": "private"},
            expires_in=3600,
            now=FIXED_TIME,
        )

        # The value TypeScript and Go both produce for identical inputs.
        self.assertIn(
            "X-Amz-Signature=d5055c164579cc08189f3efa518d271da39979487ca8b8cb49e219349b85ab78",
            url,
        )

    def test_agrees_on_the_inputs_to_the_signature(self) -> None:
        # A mismatch here explains a signature mismatch above rather than
        # leaving it a mystery.
        config = fixed_config()
        scheme, host, path = config.object_address("photo.jpg")

        url = presign(
            access_key_id=config.access_key_id,
            secret_access_key=config.secret_access_key,
            session_token=None,
            method="PUT",
            scheme=scheme,
            host=host,
            path=path,
            region=config.region,
            headers={"x-amz-acl": "private"},
            expires_in=3600,
            now=FIXED_TIME,
        )

        self.assertIn(
            "X-Amz-Credential=conformance-key%2F20260811%2Fus-east-1%2Fs3%2Faws4_request", url
        )
        self.assertIn("X-Amz-Date=20260811T120000Z", url)
        self.assertIn("X-Amz-SignedHeaders=host%3Bx-amz-acl", url)
        self.assertTrue(url.startswith("https://conformance-bucket.s3.us-east-1.amazonaws.com/"))

    def test_temporary_credentials_carry_their_token(self) -> None:
        # The deployment shape AWS recommends — ECS, EKS IRSA, OIDC — and the
        # one that fails with a signature error when the token is dropped.
        config = fixed_config()
        config.session_token = "IQoJb3JpZ2luX2VjEBYaCXVzLWVhc3QtMSJH"
        scheme, host, path = config.object_address("photo.jpg")

        url = presign(
            access_key_id=config.access_key_id,
            secret_access_key=config.secret_access_key,
            session_token=config.session_token,
            method="PUT",
            scheme=scheme,
            host=host,
            path=path,
            region=config.region,
            expires_in=3600,
            now=FIXED_TIME,
        )

        self.assertIn("X-Amz-Security-Token=", url)


class KeyAgreement(unittest.TestCase):
    def test_matches_the_other_implementations(self) -> None:
        # A key that differs between implementations means the same upload
        # lands in two different places.
        cases = [
            ("photo.jpg", "photo.jpg"),
            ("my photo.jpg", "my_photo.jpg"),
            ("file(1).pdf", "file_1_.pdf"),
            ("a,b.csv", "a_b.csv"),
            ("report-2024.final.pdf", "report-2024.final.pdf"),
            ("UPPER_case-99.TXT", "UPPER_case-99.TXT"),
            # The bug that motivated the rewrite: these three collapsed to
            # `.pdf` and overwrote one another.
            ("文档.pdf", "文档.pdf"),
            ("写真.pdf", "写真.pdf"),
            ("Отчёт.pdf", "Отчёт.pdf"),
            ("café.txt", "café.txt"),
            (".gitignore", ".gitignore"),
        ]

        for original, expected in cases:
            with self.subTest(original):
                self.assertEqual(generate_key(original), expected)

    def test_distinct_names_produce_distinct_keys(self) -> None:
        names = ["文档.pdf", "写真.pdf", "报告.pdf", "日本語.pdf", "한국어.pdf", "///.pdf", "???.pdf"]
        keys = [generate_key(name) for name in names]
        self.assertEqual(len(set(keys)), len(names), f"collision among {keys}")

    def test_never_creates_a_directory_level(self) -> None:
        self.assertNotIn("/", generate_key("evil/../../etc/passwd"))


class ValidationAgreement(unittest.TestCase):
    def test_messages_match_the_other_implementations(self) -> None:
        # A user sees this string; it should not depend on which server
        # answered the request.
        route = image(max_size="5MB")
        from pushduck import FileMeta

        rejected = route.validate(FileMeta("huge.jpg", 50 * 1024 * 1024, "image/jpeg"))
        assert rejected is not None
        self.assertEqual(rejected.message, "File size 50.0MB exceeds maximum 5.0MB")
        self.assertEqual(rejected.code, "FILE_TOO_LARGE")

        self.assertIsNone(route.validate(FileMeta("a.png", 10, "image/png")))
        rejected = route.validate(FileMeta("a.pdf", 10, "application/pdf"))
        assert rejected is not None
        self.assertEqual(rejected.code, "FILE_TYPE_NOT_ALLOWED")


class CompletionTokens(unittest.TestCase):
    def test_round_trips_and_rejects_tampering(self) -> None:
        router = Router(fixed_config())

        token = router._sign_completion("photo.jpg", "imageUpload")
        claim = router._verify_completion(token)
        self.assertEqual(claim["key"], "photo.jpg")
        self.assertEqual(claim["route"], "imageUpload")

        payload, signature = token.split(".")
        with self.assertRaises(Exception):
            router._verify_completion(f"bm90LWEtdG9rZW4.{signature}")
        with self.assertRaises(Exception):
            router._verify_completion(f"{payload}.wrong")


class PartSizing(unittest.TestCase):
    def test_respects_provider_limits(self) -> None:
        self.assertEqual(choose_part_size(10 * (1 << 20), 1 << 20), MIN_PART_SIZE)

        huge = 100 * 1024 * (1 << 20)
        size = choose_part_size(huge, MIN_PART_SIZE)
        self.assertLessEqual(huge // size, MAX_PARTS)


if __name__ == "__main__":
    unittest.main()


class ChannelContract(unittest.TestCase):
    """The metadata channel decides the upload's metadata, and nothing else does.

    The contract this replaces inferred too much from a single return value. A
    handler that returned ``None`` — the natural shape for one that only
    authenticates — promoted the *client's* metadata to authoritative, so a
    caller could assert ``{"userId": "someone-else"}`` and have the application
    read it as though the server had vouched for it.

    The channel design removes the inference rather than correcting it: there is
    no longer a return value that means two things.
    """

    @staticmethod
    def presign(route, client_metadata):
        import asyncio
        import json as _json

        from pushduck import Request, Router, UploadConfig

        router = Router(UploadConfig(bucket="b", access_key_id="k", secret_access_key="s"))
        router.add("up", route)

        response = asyncio.run(
            router.handle(
                Request(
                    method="POST",
                    path="/u?route=up",
                    query={"route": "up"},
                    headers={"content-type": "application/json"},
                    body=_json.dumps(
                        {
                            "files": [{"name": "a.jpg", "size": 10, "type": "image/jpeg"}],
                            "metadata": client_metadata,
                        }
                    ).encode(),
                )
            )
        )
        return response.status, _json.loads(response.body)

    SPOOFED = {"userId": "attacker", "role": "admin"}

    def test_the_metadata_channel_replaces_the_client_metadata(self) -> None:
        from pushduck import Route, file as file_route

        status, body = self.presign(
            Route(schema=file_route(), metadata=lambda ctx, f: {"userId": "real"}),
            self.SPOOFED,
        )
        self.assertEqual(status, 200)
        # Replaced, not merged: `role` must not survive.
        self.assertEqual(body["results"][0]["metadata"], {"userId": "real"})

    def test_no_metadata_channel_leaves_no_metadata(self) -> None:
        from pushduck import Route, file as file_route

        status, body = self.presign(
            Route(schema=file_route(), authorize=[lambda request: None]), self.SPOOFED
        )
        self.assertEqual(status, 200)
        self.assertEqual(
            body["results"][0]["metadata"], {},
            "a route that publishes no metadata must not promote the client's claims",
        )

    def test_a_route_with_no_channels_still_publishes_nothing(self) -> None:
        """The change of behaviour, asserted deliberately.

        A public route used to forward the client's metadata as the upload's,
        which made "I forgot to add a handler" and "I trust this caller"
        indistinguishable on the wire. Forwarding it is still available — it is
        now something an application *writes*, and can be grepped for.
        """
        from pushduck import Route, file as file_route

        status, body = self.presign(Route(schema=file_route()), {"albumId": "summer"})
        self.assertEqual(status, 200)
        self.assertEqual(body["results"][0]["metadata"], {})

    def test_forwarding_client_metadata_is_available_and_explicit(self) -> None:
        from pushduck import Route, file as file_route

        status, body = self.presign(
            Route(
                schema=file_route(),
                metadata=lambda ctx, f: dict(ctx.client_metadata),
            ),
            {"albumId": "summer"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(body["results"][0]["metadata"], {"albumId": "summer"})

    def test_returning_a_non_mapping_is_a_loud_failure(self) -> None:
        from pushduck import Route, file as file_route

        status, body = self.presign(
            Route(schema=file_route(), metadata=lambda ctx, f: "oops"), self.SPOOFED
        )
        self.assertGreaterEqual(status, 500)
        self.assertNotIn("attacker", json.dumps(body))

    def test_the_file_is_available_to_every_per_file_channel(self) -> None:
        from pushduck import Route, file as file_route

        status, body = self.presign(
            Route(schema=file_route(), metadata=lambda ctx, f: {"name": f.name}), {}
        )
        self.assertEqual(status, 200)
        self.assertEqual(body["results"][0]["metadata"], {"name": "a.jpg"})

    def test_a_misspelled_channel_fails_at_import(self) -> None:
        """At import time, naming the field — rather than on a user's first
        upload, or not at all."""
        from pushduck import Route

        with self.assertRaises(TypeError) as caught:
            Route(authorise=[lambda request: None])
        self.assertIn("authorise", str(caught.exception))
