### ⚠️ Breaking changes

**Completion now requires the token issued at presign.**

A completion names its own key. Tolerating an absent token meant anyone who
could reach the endpoint could assert that an arbitrary object had been
uploaded — firing `onComplete` for a key they never touched — and on any route
without middleware the same request was answered with a working presigned GET
URL for that key.

The current client already sends the token, so a matched client and server need
no change. A deployment still serving clients older than 0.7.0 can opt out per
route, and those clients can then complete but still receive no presigned
download URL:

```ts
upload.image().requireCompletionToken(false)   // TypeScript
```
```go
pushduck.AllowUntokenedCompletion()            // Go
```
```python
Route(schema=image(), require_completion_token=False)   # Python
```

**`.paths()` and `.expiresIn()` no longer mutate the route.**

They return a new route, so a discarded return value silently loses the
setting. There is no error and no warning:

```ts
const route = upload.image().maxSize("5MB");
route.paths({ prefix: "avatars" });   // ← discarded; the prefix is lost
createRouter({ avatar: route });
```

Reassign, or chain in one expression:

```ts
const route = upload.image().maxSize("5MB").paths({ prefix: "avatars" });
```

**The `gcs` provider takes an HMAC key, not a service-account key.**

`.provider("gcs")` failed at the first request since it was added: a
service-account key can't produce the S3-style signature pushduck sends. It now
uses GCS's XML API with an HMAC key ([setup guide](https://pushduck.org/docs/providers/google-cloud)):

```diff
 .provider("gcs", {
   bucket: process.env.GCS_BUCKET!,
-  projectId: "…",
-  keyFilename: "./service-account.json",
+  accessKeyId: process.env.GCS_ACCESS_KEY_ID!,          // GOOG…
+  secretAccessKey: process.env.GCS_SECRET_ACCESS_KEY!,
 })
```

**The route `suffix` option is removed.** It produced keys like
`photo.jpg/processed`. Use `.paths({ name })` instead, which also gives you
`name: "unique"` for collision-free keys. A *computed* prefix that resolves to
an empty segment (`users/${undefined}`) now fails the file instead of quietly
writing to `users/`.

**A `generateKey` that returns an unsafe key now fails the file.** Keys
containing `?`, `#`, `%`, `..`, an empty segment or a leading `/` are refused.
Other characters are sanitised per segment, so `acme corp/x` becomes
`acme_corp/x`. Default keys are unchanged.

### 🔁 Behaviour changes to check when upgrading

- **Completion checks the stored object.** Each completion makes one HEAD
  request, and an object that breaks the route's rules is deleted. The
  server's credentials need `s3:GetObject` and `s3:DeleteObject` on the bucket.
  A `complete` for a key that was never uploaded gets `NOT_FOUND`.
  `ctx.file.size` and `ctx.file.type` report the stored values.
- **`onComplete` receives the metadata from presign.** Metadata rewritten by
  the client at completion is no longer used.
- **A failed completion fails the file.** If `onComplete` throws, the client
  now marks that file `error` instead of `success`.
- **Presigned URLs sign the declared size.** A PUT or multipart part whose
  length differs from what was declared gets a 403 from storage. pushduck's
  client always sends exact lengths; custom clients that compress, re-encode or
  stream without `Content-Length` are affected.
- **`storage.exists()` and `existsWithInfo()` throw on 403** instead of
  reporting the object as missing. `metadata.getInfo` and `setCustom` throw
  `UploadError` rather than a plain `Error`.
- **`ProviderDefinition` has a required `cors` field.** This only affects code
  that writes its own provider definitions against the type.

### 🔐 Security

- **Completion was an unauthenticated read oracle (TypeScript).** On a route
  with no middleware, `POST ?action=complete` with any `key` returned a signed
  GET URL for that object. Fixed by requiring the completion token by default,
  and by issuing the download signature only against proof that the caller
  presigned the key — so the compatibility opt-out above cannot reopen it.
  Go and Python returned unsigned URLs and were never exposed to the read
  oracle, but their completion hooks were reachable the same way and are fixed
  by the same default.

### 📦 Packaging

- **The published JavaScript is no longer minified.** If your bundler
  minifies your app (production builds of Next, Vite and the like do), it
  minifies pushduck too, so the size you ship doesn't change. Server code
  deployed straight from `node_modules` loads the larger, readable files.
  What changes is that the code in `node_modules/pushduck/dist` can be
  read and audited, and supply-chain scanners such as Socket stop flagging it
  as minified.
- **`svelte` and `zod` are no longer declared as peer dependencies.** pushduck
  never imported either: the Svelte binding implements the store contract
  structurally, and validation has its own schema builder. Nothing changes for
  your install; scanners just stop counting their dependency trees as
  pushduck's.
- **The Next.js, Express and Fastify adapters no longer depend on their
  framework's types**, so `next`, `express`, `fastify` and `@types/express` are
  no longer peer dependencies. Each adapter declares the request and response
  members it uses (`ExpressRequestLike`, `FastifyReplyLike`, …), and a real
  request from the framework satisfies them; this is checked against each
  framework's own types in CI. `pushduck/adapters` now type-checks with
  `skipLibCheck: false` whichever frameworks you have installed. The handlers
  now return `Promise<void>` rather than the framework's response object.
