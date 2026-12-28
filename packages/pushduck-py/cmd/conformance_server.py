"""Runs the Python implementation against the shared conformance suite.

    python3 cmd/conformance_server.py
    bun run conformance --url http://localhost:4322/api/upload

Uses `http.server` so the suite can be run with no dependencies at all —
including no ASGI server — which matters for a package whose selling point is
that it drags nothing into your application.
"""

from __future__ import annotations

import asyncio
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from pushduck import (  # noqa: E402
    Request,
    Route,
    Router,
    UploadConfig,
    UploadError,
    file,
    image,
)
from pushduck.router import parse_query  # noqa: E402

PORT = int(os.environ.get("PORT", "4322"))

# Presigning is pure computation, so by default this needs no bucket and no
# network. CONFORMANCE_STORAGE=http://KEY:SECRET@host:port/bucket backs it with
# a real bucket, for the cases about the stored object (pass the same URL to the
# runner as --storage).
storage = urlsplit(os.environ.get("CONFORMANCE_STORAGE", ""))

config = (
    UploadConfig(
        bucket=storage.path.strip("/"),
        region="us-east-1",
        access_key_id=unquote(storage.username or ""),
        secret_access_key=unquote(storage.password or ""),
        endpoint=f"{storage.scheme}://{storage.netloc.rpartition('@')[2]}",
        force_path_style=True,
    )
    if storage.netloc
    else UploadConfig(
        bucket="conformance-bucket",
        region="us-east-1",
        access_key_id="conformance-key",
        secret_access_key="conformance-secret",
    )
)

router = Router(config)


def require_conformance_token(request: Request) -> None:
    if request.header("authorization") != "Bearer conformance-token":
        raise UploadError("UNAUTHORIZED", "Sign in to upload")


# Exactly the route surface `conformance/README.md` requires, so a failure means
# the implementation disagrees with the protocol rather than that the servers
# were configured differently.
router.add("imageUpload", Route(schema=image(max_size="5MB", max_files=10)))
router.add("fileUpload", Route(schema=file(max_size="50MB")))

router.add(
    "privateUpload",
    Route(
        schema=file(max_size="5MB"),
        authorize=[require_conformance_token],
        metadata=lambda ctx, f: {"userId": "conformance-user"},
    ),
)

# Authenticates and publishes nothing — the shape that reveals whether an
# implementation treats "no metadata" as "keep whatever the client sent".
#
# Under the channel design this is simply a route with `authorize` and no
# `metadata`. There is no longer any way to spell it that could be misread,
# which is the whole point: the previous spelling was `return None` from a
# handler whose return value was also the metadata.
router.add(
    "strictUpload",
    Route(schema=file(max_size="5MB"), authorize=[require_conformance_token]),
)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _serve(self) -> None:
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else b""

        path, _, query_string = self.path.partition("?")

        response = asyncio.run(
            router.handle(
                Request(
                    method=self.command,
                    path=self.path,
                    query=parse_query(query_string),
                    headers={k.lower(): v for k, v in self.headers.items()},
                    body=body,
                )
            )
        )

        self.send_response(response.status)
        for key, value in response.headers.items():
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(response.body)))
        self.end_headers()
        self.wfile.write(response.body)

    do_GET = _serve
    do_POST = _serve

    def log_message(self, *args: object) -> None:  # noqa: D102 - quiet by default
        pass


if __name__ == "__main__":
    print(f"Python conformance server on http://localhost:{PORT}/api/upload", flush=True)
    ThreadingHTTPServer(("", PORT), Handler).serve_forever()
