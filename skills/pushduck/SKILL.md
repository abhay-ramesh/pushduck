---
name: pushduck
description: Add direct-to-storage file uploads to a web app with pushduck. Use when the user wants file or image uploads, avatar or document upload, S3, Cloudflare R2, Google Cloud Storage, DigitalOcean Spaces, MinIO or Neon storage, presigned upload URLs, or asks to set up or fix pushduck. Covers install, the server route, provider config, the client hook, auth, key paths, saving uploads, bucket CORS and verification.
---

# Set up pushduck

pushduck signs uploads on your server; the browser then sends the file straight to the bucket, so bytes never pass through the app. A working setup is four things: **a server route**, **a provider config**, **a client hook**, and **bucket CORS**. Missing CORS is the most common reason a correct setup fails, so never skip step 6.

Full docs as markdown: once pushduck is installed, `node_modules/pushduck/dist/docs/llms.txt`, which matches the installed version. If that file isn't there, https://pushduck.org/llms.txt. Both are an index; read only the pages you need, and trust them over what you remember.

## 1. Inspect the project first

Before writing anything, find out:

- **Framework** — Next.js App Router (`app/`), Pages Router (`pages/api`), or another (SvelteKit, Nuxt, Remix, Astro, Hono, Express, Fastify, Expo…).
- **Package manager** — from the lockfile (`pnpm-lock.yaml`, `yarn.lock`, `bun.lock`, `package-lock.json`).
- **Storage provider** — from existing env vars (table in step 3). If none is configured, ask the user which provider to use; don't invent credentials.
- **Auth** — how the app identifies the current user (session helper, Clerk, Auth.js, Better Auth…). Uploads should be tied to a user.

## 2. Install

```bash
npm install pushduck   # or pnpm add / yarn add / bun add
```

One runtime dependency (`aws4fetch`). No AWS SDK.

## 3. Server route

Next.js App Router, `app/api/upload/route.ts`:

```ts
import { createUploadConfig, UploadError } from "pushduck/server";

const { upload } = createUploadConfig()
  // A function, so env vars are read on the first request, not at build time.
  .provider("aws", () => ({
    bucket: process.env.S3_BUCKET!,
    region: process.env.AWS_REGION!,
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
  }))
  .build();

const router = upload.createRouter({
  imageUpload: upload
    .image()
    .maxSize("5MB")
    .middleware(async ({ req }) => {
      const user = await getCurrentUser(req); // the app's own auth helper
      if (!user) throw new UploadError("UNAUTHORIZED", "Unauthorized");
      return { userId: user.id };
    })
    .paths({
      prefix: ({ metadata }) => `users/${metadata.userId}`,
      name: "unique",
    })
    .onComplete(async ({ storagePath, metadata, uploadId }) => {
      // Save storagePath (permanent). uploadId is a stable idempotency key.
      await saveUpload({
        id: uploadId,
        userId: metadata.userId,
        key: storagePath,
      }); // the app's own persistence
    }),

  documentUpload: upload
    .file()
    .accept(["application/pdf"])
    .maxSize("20MB")
    .maxFiles(5),
});

export const { GET, POST } = router.handlers;
export type AppRouter = typeof router;
```

Use `upload` from `build()`. `s3` is a deprecated alias.

### Providers

Pick the `.provider(...)` call for the user's storage. Env var names are the ones `npx @pushduck/cli` reads, so its `test` and `cors` commands work without flags.

| Provider             | `.provider(` id        | Options → env vars                                                                                                                                                                                    |
| -------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AWS S3               | `"aws"`                | `bucket` S3_BUCKET · `region` AWS_REGION · `accessKeyId` AWS_ACCESS_KEY_ID · `secretAccessKey` AWS_SECRET_ACCESS_KEY                                                                                  |
| Cloudflare R2        | `"cloudflareR2"`       | `bucket` R2_BUCKET · `accountId` CLOUDFLARE_ACCOUNT_ID · `accessKeyId` CLOUDFLARE_R2_ACCESS_KEY_ID · `secretAccessKey` CLOUDFLARE_R2_SECRET_ACCESS_KEY · optional `jurisdiction: "eu"` for EU buckets |
| Google Cloud Storage | `"gcs"`                | `bucket` GCS_BUCKET · `accessKeyId` GCS_ACCESS_KEY_ID · `secretAccessKey` GCS_SECRET_ACCESS_KEY. Uses an **HMAC key** (Cloud Storage → Settings → Interoperability), not a service-account JSON       |
| DigitalOcean Spaces  | `"digitalOceanSpaces"` | `bucket` DO_SPACES_BUCKET · `region` DO_SPACES_REGION · `accessKeyId` DO_SPACES_ACCESS_KEY_ID · `secretAccessKey` DO_SPACES_SECRET_ACCESS_KEY                                                         |
| MinIO                | `"minio"`              | `bucket` MINIO_BUCKET · `endpoint` MINIO_ENDPOINT · `accessKeyId` MINIO_ACCESS_KEY_ID · `secretAccessKey` MINIO_SECRET_ACCESS_KEY                                                                     |
| Neon Object Storage  | `"neonStorage"`        | `bucket` NEON_STORAGE_BUCKET · `endpoint` AWS_ENDPOINT_URL_S3 · `accessKeyId` AWS_ACCESS_KEY_ID · `secretAccessKey` AWS_SECRET_ACCESS_KEY                                                             |
| Other S3-compatible  | `"s3Compatible"`       | `bucket` · `endpoint` · `accessKeyId` · `secretAccessKey`                                                                                                                                             |

Add the variables to the env file the framework loads (`.env.local` for Next.js) and to the deploy target. Never expose them to the client: no `NEXT_PUBLIC_`, `VITE_` or `PUBLIC_` prefix.

### Other frameworks

`router.handlers.GET` and `.POST` take a Web `Request` and return a `Response`, so any Web-standard framework mounts them directly (SvelteKit, Remix, Astro, Hono, Elysia, Nuxt/Nitro, Bun, Workers). Node-style frameworks use an adapter from `pushduck/adapters`: `toExpressHandler`, `toFastifyHandler`, `toNextJsPagesHandler`. Fetch the framework's page before writing its route: `https://pushduck.org/docs/integrations/<framework>.mdx` (index at https://pushduck.org/docs/integrations.mdx).

## 4. Client

React (Next.js, Remix, Vite), `lib/upload-client.ts`:

```ts
import { createUploadClient } from "pushduck/client";
import type { AppRouter } from "@/app/api/upload/route"; // type-only: no server code reaches the browser

export const upload = createUploadClient<AppRouter>({
  endpoint: "/api/upload",
});
```

In a component (`"use client"` in Next.js):

```tsx
const { uploadFiles, files, isUploading, errors, cancelAll } =
  upload.imageUpload();

<input
  type="file"
  accept="image/*"
  multiple
  disabled={isUploading}
  onChange={(e) => uploadFiles(Array.from(e.target.files ?? []))}
/>;

{
  files.map((f) => (
    <div key={f.id}>
      {f.name}: {f.status} {f.progress}%
      {f.status === "success" && <img src={f.presignedUrl} alt={f.name} />}
      {f.status === "error" && <span>{f.error}</span>}
    </div>
  ));
}
```

Each file has `storagePath` (permanent: store it), `presignedUrl` (expires in about an hour: display only, never store), `publicUrl` (only if the bucket is public), and on failure `error` and a stable `errorCode`. `url` and `key` are deprecated.

Other clients use the same router type: `pushduck/vue` (`useUploadRoute`, `createUploadClient`), `pushduck/svelte` and `pushduck/solid` (`createUploadRoute`, `createUploadClient`), and `pushduck/react-native` for Expo.

## 5. Keys

Set `.paths({ prefix, name: "unique" })` per route (above). `"unique"` adds a random id to the filename and is the default after 0.8.0; up to 0.8.0 two uploads of `photo.jpg` overwrite each other unless you set it. For a prefix on every route, start the config with `createUploadConfig().paths({ prefix: "uploads" })`. A computed prefix that resolves to an empty segment fails the file instead of writing to the wrong folder.

## 6. Bucket CORS (required)

The browser talks to the bucket directly, so the bucket must allow the app's origins. Use the CLI, which reads the env vars above:

```bash
npx @pushduck/cli cors check --origin http://localhost:3000 https://app.example.com
npx @pushduck/cli cors apply --origin http://localhost:3000 https://app.example.com --yes
```

`apply` adds the origins and keeps existing rules. Without `--yes` it asks first, and in a shell with no terminal it stops. Ask before running it against a production bucket. If the CLI can't reach the bucket, the rule needs `PUT` and `GET` from those origins and must expose `ETag` (multipart uploads fail without it); the provider page has the exact steps.

## 7. Bucket permissions

The credentials need `PutObject`, `GetObject` and `DeleteObject` on the bucket. Completion reads the stored object back to verify it, and deletes objects that break the route's rules.

## 8. Verify

1. `npx @pushduck/cli test` checks the credentials and the bucket.
2. Run the app and upload a file: it should reach `success`, and the object should be in the bucket under the expected key.
3. If the browser shows a bare network or CORS error on the PUT, recheck step 6 for the exact origin, including port.

## Rules

- `.image()` accepts SVG, which can carry scripts. For images shown on the app's own domain, add `.accept(["image/jpeg", "image/png", "image/webp"])`.
- `.maxFiles(n)` is enforced on the server, per request, in versions after 0.8.0. Up to 0.8.0 it is only sent to the client.
- R2: `publicUrl` only works with `customDomain` set to the bucket's public domain. Without one, use `presignedUrl`.
- Keep credentials on the server. The client only imports the router **type**.
- Authorise in `.middleware()`: whatever it returns becomes the file's trusted `metadata`, and anything thrown rejects the upload before a URL is signed. Throw `UploadError` with a code (`UNAUTHORIZED`, `FORBIDDEN`, `RATE_LIMITED`…) for the matching status; a plain `Error` is reported as a 500 with its message hidden.
- Store `storagePath`, not `presignedUrl`.
- Failed files carry an `errorCode`. Each has a page: `https://pushduck.org/errors/<code>`, or `dist/docs/errors/` in the package.
- Use `.onComplete`, not the deprecated `.onUploadComplete`.
- Next.js: the route must export both `GET` and `POST`.
