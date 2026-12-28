### 🔐 Security

- **`.defaults()`, `.hooks()` and `.security()` are now enforced.** They were
  accepted and ignored, so a config with `.defaults({ maxFileSize: "10MB" })`
  had no size limit unless each route set one. If you use them, check that
  the values are what you want before upgrading, because they now apply:
  - `defaults.maxFileSize` and `allowedFileTypes` limit every route that
    doesn't set its own with `.maxSize()` or `.accept()`.
  - `defaults.metadata` is added under what middleware returns.
  - `hooks` run for every route, before the route's own.
  - `security.requireAuth` makes `createRouter()` throw if a route has no
    `.middleware()`.
  - `security.allowedOrigins` answers other sites' browser requests with a 403.
    The app's own origin always passes.
  - `security.rateLimiting` still can't be enforced, because pushduck keeps no
    state between requests. It now warns and is deprecated: limit in
    `.middleware()`.
- **A route keeps every check you give it.** `.refine()` was dropped by any
  limit called after it, and by a second `.refine()`, so
  `upload.file().refine(check).maxSize("5MB")` never ran `check`. If you use
  `.refine()`, expect files it refuses to be refused now.
- **`upload.image({ accept: ["image/png"] })` accepts only PNGs.** It accepted
  every image. The `.accept()` method was not affected.
- **`.requireCompletionToken(false)` affects only the route it is called on.**
  It also changed the route it was derived from.

### 🔁 Behaviour changes to check when upgrading

- **The client's `onComplete` now runs.** It was documented as the replacement
  for `onSuccess` and was never called. If you pass both, only `onComplete` runs.
- **Finished files on the client carry `storagePath` and `publicUrl`.** The
  server always sent them; the client dropped them. Files uploaded in parts now
  also have a `presignedUrl`, as smaller files do.
- **`pushduck/solid` works with Solid 2** as well as Solid 1. Its state reads as
  before, but is no longer a Solid store, so `unwrap(state)` returns it
  unchanged. Use `{ ...file }` for a plain copy.
- **One `.accept()` list means "any of these".** `.accept(["image/png", ".svg"])`
  used to require both, so it rejected every PNG. It now matches either, like
  the HTML `accept` attribute.
- **A later `.accept()` replaces the whole earlier list.** It used to replace the
  types and keep the extensions, or the other way round, so
  `.accept(["image/*", ".pdf"]).accept("image/png")` refused every PNG. Check
  routes that relied on two calls adding up: `.accept("application/pdf")
.accept(".pdf")`, and `upload.image().accept(".png")`, now look only at the
  extension. Name the type instead.
- **Allowed types and extensions ignore case and the leading dot.** The
  documented `allowedExtensions: [".pdf"]` rejected every PDF.
- **Every upload gets its own key.** `photo.jpg` is now stored as
  `photo-k3x9m2a7qp.jpg`. Until now a second `photo.jpg` in the same folder
  replaced the first, which with no folder per user meant other people's files.
  Files already stored are not touched. If you want a new file to replace the
  old one, set `.paths({ name: "original" })`, or return `file.Name` from the
  storage path hook in Go and Python. In both, `UniqueName` / `unique_name`
  gives the same name for paths of your own.
- **`.maxFiles()` is enforced.** The server signed any number of files. A batch
  over the limit is now refused as a whole with a 400 `TOO_MANY_FILES`. Go has
  `MaxFiles(n)` and Python `max_files=n`.
- **Refused files say why.** Too large is `FILE_TOO_LARGE` and the wrong type is
  `FILE_TYPE_NOT_ALLOWED`. Both were `VALIDATION_FAILED`, so update any client
  code that compares `errorCode` with it.
- **`storage.list` and `storage.delete` see every file.** S3 returns 1000 keys
  per request and pushduck made one, so `byExtension`, `bySize`, `byDate`,
  `directories`, a `maxFiles` above 1000 and `delete.byPrefix` silently left
  the rest out. File names with `&`, `<` or quotes are no longer returned
  escaped, which also kept `delete.byPrefix` from deleting them.
- **`delete.byPrefix("")` throws.** An empty prefix is the whole bucket. The
  result has a new `isTruncated`, for when `maxFiles` left some behind.
- **Listings no longer claim `application/octet-stream`.** `contentType` is
  `undefined` unless you pass `includeMetadata: true`, which now works and
  costs one request per file. The type is `ListedFile`.
- **`storage.validation.connection()` checks the bucket and the key.** It
  reported success for any answer, a 403 included. It now returns a `code` too.
- **Listing and deleting throw `UploadError`**, with `STORAGE_ACCESS_DENIED`
  for a 403. Deleting reported `S3_CONNECTION_FAILED` for everything.
- **`storage.upload.presignedUrl({ metadata })` stores the metadata.** It was
  dropped.
- **An upload client can be printed, awaited and serialized.** Reading a symbol
  from `upload` threw, `JSON.stringify(upload)` started a hook, and
  `await upload` never settled in Vue, Svelte and Solid. All four frameworks
  now share one implementation.
- **A route is one immutable value.** `upload.file()` and `upload.image()`
  return an `UploadRoute`, and every method returns a new one. Limits can follow
  `.middleware()`, and routes can share a base. Calling a method without using
  its result does nothing now: `route.onComplete(hook)` on its own line must
  become `const next = route.onComplete(hook)`.
- **An unreadable size throws when the route is defined.** `.maxSize("5 megs")`
  used to fail every upload instead. In `defaults.maxFileSize` it is a
  `CONFIG_INVALID` error on the first request.
- **`.maxSize(0)` allows only empty files.** It used to mean no limit. Leave
  `.maxSize()` out for that.
- **`.refine()` receives `{ name, size, type }`, not a `File`.** Its bytes were
  always empty, because files go straight to storage. Inspect contents in
  `.onComplete()`.
- **A route's `.onProgress()` warns.** It was never called. Use the client's.
- **`init` writes a route that refuses uploads in production** until you put your
  sign-in check in its `requireUser()`. It used to accept everyone, with a
  comment asking you to change that. In development it still accepts everyone.
  Routes you already have are not touched.
- **`pushduck test` checks the whole upload.** It said the setup worked once the
  credentials reached the bucket, so a read-only key or a bucket without a CORS
  rule passed. It now writes a small file, reads it back and deletes it, and
  checks CORS for `--origin` (default `http://localhost:3000`). In CI, pass your
  site's origin. A key that may only touch objects now passes too.
- **CLI: failures exit non-zero.** `test` exited 0 when it could not connect,
  and `cors check` passed when it could not reach the bucket. A wrong or missing
  flag now exits 2. `init` no longer replaces a file you have edited unless you
  pass `--force`.

- **Types have one name.** `S3UploadedFile`, `S3Router`, `S3RouteUploadResult`,
  `S3RouteUploadConfig`, `S3FileMetadata`, the `S3…` hook types and
  `RouterRouteNames` still work and are now deprecated: drop the `S3`
  (`UploadResult`, `UploadRouteConfig`, `UploadRouter`, `RouteNames`). Type
  errors name the type you can import. They used to say `S3Router`
  when you had written `UploadRouter`.

### 🗑️ Removed

- `upload.object()`: a route made with it refused every upload. Declare one
  route per kind of file.
- `.transform()` and `.optional()`: their results were never used.
- `S3Route`, `S3Schema`, `S3FileSchema`, `S3ImageSchema`, `S3ArraySchema` and
  `S3ObjectSchema`: replaced by `UploadRoute`, made with `upload.file()` or
  `upload.image()`. The matching `InferS3*`, `InferFile*`, `InferRouteInput` and
  `InferRouteOutput` types always resolved to `File`.
- `route.validate(file)` reports the same codes as the server
  (`FILE_TYPE_NOT_ALLOWED`), not its own (`INVALID_FILE_TYPE`).

### 🤖 For coding agents

- **The docs ship in the package.** `node_modules/pushduck/dist/docs/llms.txt`
  indexes every docs page as Markdown, matching the installed version. The setup skill
  is at `skills/pushduck/SKILL.md`. The package grows from 224 KB to 435 KB;
  nothing is added to your bundle.
- **`pushduck init` runs without a terminal.** Every question has a flag,
  `--json` prints the result, `--dry-run` changes nothing. It also adds a short
  note to `AGENTS.md` that points at those docs (`--skip-agents` leaves it out).
- **`init` lets the browser reach your bucket.** After it checks the connection it
  offers to add the CORS rule for `http://localhost:3000`, which was the step
  people had to find for themselves. Without a terminal, pass
  `--allow-origin <url...>`.
- **`pushduck add-route`** writes the route into your router. It used to print it.
  It uses the file's `requireUser()` when there is one.
- **Every error code has a page** that says what it means and how to fix it:
  `pushduck.org/errors/<code>`.
