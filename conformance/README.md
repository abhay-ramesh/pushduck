# pushduck conformance suite

A language-neutral test suite for pushduck **server** implementations.

The wire protocol is specified in prose at
[`docs/content/docs/protocol.mdx`](../docs/content/docs/protocol.mdx). Prose is
necessary and not sufficient: the specification says that a file failing
validation is reported _per file_ as a `200` with `results[].success: false`,
not as a `4xx` for the whole request — and while writing the Bun test suite the
author of this repository read that rule, implemented the assertion backwards,
and only discovered it because the reference server disagreed.

Someone implementing this in Go or Python from the same prose would make the
same mistake, and nothing would tell them. That is what this suite is for.

## What it is

A directory of JSON fixtures and a runner that points at a base URL. Fixtures
describe a request and the shape of an acceptable response. They contain no
language-specific constructs, so a Go or Python implementation can run the same
files through its own runner if it prefers not to depend on Node.

```
conformance/
  fixtures/*.json   the cases
  runner/           a reference runner (TypeScript)
  README.md
```

## Running it against a server

```bash
bun run conformance --url http://localhost:3000/api/upload
```

The suite exercises the routes below, so an implementation under test must
expose them. This is deliberately part of the contract: without a fixed route
surface, no fixture could assert anything about validation.

| Route           | Constraint                                                         |
| --------------- | ------------------------------------------------------------------ |
| `imageUpload`   | images only, max 5 MB, max 10 files                                |
| `fileUpload`    | any type, max 50 MB                                                |
| `privateUpload` | any type, max 5 MB, requires auth                                  |
| `strictUpload`  | any type, max 5 MB, requires auth, handler returns **no** metadata |

`privateUpload` must reject a request without `Authorization` with a `401`
`UNAUTHORIZED` problem document, and accept `Authorization: Bearer conformance-token`.

`strictUpload` takes the same credential, but its handler returns nothing. That
distinction exists to pin down a rule an implementation can get wrong in a way
nothing else notices: a handler that authenticates and returns no metadata must
leave the upload with _no_ metadata, not with whatever the client sent. Treating
"returned nothing" as "keep the client's claims" silently promotes untrusted
input to authoritative — which is the shape of an authorisation bug, not a
formatting one.

## Why responses are matched by shape

A presigned URL contains a signature, a timestamp and a credential scope. A key
contains whatever the implementation's key generator produced. None of that can
be compared by equality across implementations, and requiring it to match would
specify things the protocol deliberately leaves open.

So `expect.body` is a _pattern_. Plain values must match exactly; objects and
arrays are matched recursively; and these matchers describe the rest:

| Matcher                     | Passes when                              |
| --------------------------- | ---------------------------------------- |
| `{"$type": "string"}`       | the value has that JSON type             |
| `{"$contains": "X-Amz-"}`   | a string contains that substring         |
| `{"$matches": "^https://"}` | a string matches that regular expression |
| `{"$absent": true}`         | the key is missing or `null`             |
| `{"$any": true}`            | the key is present with any value        |

Unlisted response keys are ignored, so an implementation may return additional
fields — that is what makes the protocol extensible without breaking this suite.

## Cases that span several requests

Some rules are only visible across requests: a token earned on one route must
not complete an upload on another, and a completion must check what the upload
actually stored. These cases are a list of `steps`. A step can save values from
its response and use them in a later step:

```json
"steps": [
  {
    "request": { "query": { "route": "fileUpload" }, "body": { "files": [ … ] } },
    "save": { "key": "results.0.key", "token": "results.0.completionToken" }
  },
  {
    "request": {
      "query": { "route": "imageUpload", "action": "complete" },
      "body": { "completions": [{ "key": "${key}", "completionToken": "${token}", … }] }
    },
    "expect": { "status": 403 }
  }
]
```

Besides `request`, a step can be:

| Step                                     | Does                                                               |
| ---------------------------------------- | ------------------------------------------------------------------ |
| `{"upload": {"url", "headers", "size"}}` | `PUT`s `size` bytes to a URL the server issued, as a browser would |
| `{"store": {"key", "size", "type"}}`     | writes an object straight to the bucket, bypassing the server      |
| `{"head": {"key"}}`                      | asks the bucket whether an object exists                           |

`store` and `head` need the bucket the server writes to. So do cases that
check what completion does with a stored object. Such a case says
`"needs": ["storage"]` and is skipped unless the runner is given that bucket:

```bash
CONFORMANCE_STORAGE=http://minioadmin:minioadmin@127.0.0.1:9010/test-uploads \
  go run ./cmd/conformance-server        # or the TypeScript / Python server
bun run conformance --url http://localhost:4320/api/upload \
  --storage http://minioadmin:minioadmin@127.0.0.1:9010/test-uploads
```

### Tokens the reference servers issue

`completionToken` is opaque to the protocol. The TypeScript, Go and Python
servers share one token format, the receipt (see `protocol.mdx`). Two values
build such tokens:

| Value                                  | Becomes                                                                                                               |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `{"$seal": { …claim }}`                | a receipt sealed with the server's secret: `--receipt-secret`, else the `--storage` secret, else `conformance-secret` |
| `{"$tamper": {"token", "set": { … }}}` | the token's claim with fields replaced, under its original signature                                                  |

Every such case still holds for a server with a different token. That server
has never issued these tokens, so it refuses them with the same `403` the
case expects. For the reference servers, the case tests the specific rule,
such as expiry or the signature.

## Adding a case

Every bug found in any implementation should become a fixture here. That is the
point: a defect found once in TypeScript is then impossible to ship in Go.

Fixtures are ordinary JSON, so adding one requires no code:

```json
{
  "name": "rejects an unknown route with 404",
  "spec": "Endpoint and dispatch",
  "request": {
    "method": "POST",
    "query": { "route": "noSuchRoute" },
    "body": { "files": [] }
  },
  "expect": { "status": 404, "body": { "code": "NOT_FOUND" } }
}
```

`spec` names the section of `protocol.mdx` the case comes from, so a failure
points at the rule rather than only at the assertion.
