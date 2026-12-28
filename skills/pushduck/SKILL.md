---
name: pushduck
description: Use when a web app needs file, image, avatar, document or video uploads, drag and drop or an upload progress bar, presigned URLs, or storage on S3, Cloudflare R2, Google Cloud Storage, DigitalOcean Spaces, MinIO or Neon. Also use when code imports pushduck, or an upload fails with a CORS error, a 403 or a pushduck error code. Sets up and fixes direct-to-storage uploads with pushduck, from the server route, provider and client to auth, bucket CORS and verification.
---

# File uploads with pushduck

The server signs an upload; the browser sends the file straight to the bucket. A working setup is four things: **a server route**, **a provider config**, **a client** and **bucket CORS**.

Read the docs instead of relying on what you remember; the API has changed. Once pushduck is installed, `node_modules/pushduck/dist/docs/llms.txt` indexes them for that version. Before that, use https://pushduck.org/llms.txt. Read only the pages you need.

## 1. Look at the project

- **Framework**: Next.js App Router (`app/`), Pages Router (`pages/api`), or another.
- **Package manager**: from the lockfile.
- **Storage**: from the env vars already there (table in step 2). If there are none, ask which provider to use. Never invent credentials.
- **Auth**: how the app finds the current user. Uploads should belong to one.

In Next.js the CLI can write steps 2 and 3 for you to edit: `npx @pushduck/cli@latest init --provider cloudflare-r2 --yes` (`--dry-run` shows the changes first, `--help` lists providers). It leaves a placeholder `requireUser()` that refuses everyone in production: put the app's own auth there. Otherwise `npm install pushduck`, with the project's package manager. No AWS SDK is needed.

## 2. Server route

Next.js App Router, `app/api/upload/route.ts`:

```ts
import { createUploadConfig, UploadError } from "pushduck/server";

const { upload } = createUploadConfig()
  // A function, so env vars are read on the first request, not at build time.
  .provider("aws", () => ({
    bucket: process.env.S3_BUCKET,
    region: process.env.AWS_REGION,
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  }))
  .build();

const router = upload.createRouter({
  imageUpload: upload
    .image()
    // Without this list, `.image()` also takes SVG, which can carry scripts.
    .accept(["image/jpeg", "image/png", "image/webp"])
    .maxSize("5MB")
    .maxFiles(4)
    .middleware(async ({ req }) => {
      const user = await getCurrentUser(req); // the app's own auth helper
      // A plain Error answers 500. This answers 401.
      if (!user) throw new UploadError("UNAUTHORIZED", "Sign in to upload");
      return { userId: user.id }; // becomes `metadata` below
    })
    // After .middleware(), so `metadata` is typed.
    .paths({
      prefix: ({ metadata }) => `users/${metadata.userId}`,
      name: "unique", // "original" lets a second photo.jpg replace the first
    })
    .onComplete(async ({ storagePath, metadata, uploadId }) => {
      // The app's own persistence. uploadId is the row's idempotency key.
      await saveUpload({ id: uploadId, userId: metadata.userId, storagePath });
    }),
});

export const { GET, POST } = router.handlers; // both are needed
export type AppRouter = typeof router;
```

Mistakes that type-check and still break:

| Wrong                                                   | Right                                                                                              |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| No `.middleware()`: anyone can upload                   | Check the session in it and throw `UploadError`                                                    |
| `metadata.userId` sent by the client                    | `userId` from the session, returned by middleware                                                  |
| Saving `presignedUrl`, which stops working in an hour   | Save `storagePath`; sign a new URL to show the file later                                          |
| `publicUrl` on R2 with only the bucket's name           | Set the provider's `customDomain`, or use `presignedUrl`                                           |
| `route.onComplete(fn)` on its own line: it does nothing | Use the result: every method returns a new route                                                   |
| `NEXT_PUBLIC_`, `VITE_` or `PUBLIC_` on a credential    | Unprefixed variables, in the env file the framework loads (`.env.local` in Next.js) and the deploy |

### Providers

Env var names are the ones the CLI reads, so its commands work without flags.

| Provider             | `.provider(` id        | Options → env vars                                                                                                                                                                                    |
| -------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AWS S3               | `"aws"`                | `bucket` S3_BUCKET · `region` AWS_REGION · `accessKeyId` AWS_ACCESS_KEY_ID · `secretAccessKey` AWS_SECRET_ACCESS_KEY                                                                                  |
| Cloudflare R2        | `"cloudflareR2"`       | `bucket` R2_BUCKET · `accountId` CLOUDFLARE_ACCOUNT_ID · `accessKeyId` CLOUDFLARE_R2_ACCESS_KEY_ID · `secretAccessKey` CLOUDFLARE_R2_SECRET_ACCESS_KEY · optional `jurisdiction: "eu"` for EU buckets |
| Google Cloud Storage | `"gcs"`                | `bucket` GCS_BUCKET · `accessKeyId` GCS_ACCESS_KEY_ID · `secretAccessKey` GCS_SECRET_ACCESS_KEY. Uses an **HMAC key** (Cloud Storage → Settings → Interoperability), not a service-account JSON       |
| DigitalOcean Spaces  | `"digitalOceanSpaces"` | `bucket` DO_SPACES_BUCKET · `region` DO_SPACES_REGION · `accessKeyId` DO_SPACES_ACCESS_KEY_ID · `secretAccessKey` DO_SPACES_SECRET_ACCESS_KEY                                                         |
| MinIO                | `"minio"`              | `bucket` MINIO_BUCKET · `endpoint` MINIO_ENDPOINT · `accessKeyId` MINIO_ACCESS_KEY_ID · `secretAccessKey` MINIO_SECRET_ACCESS_KEY                                                                     |
| Neon Object Storage  | `"neonStorage"`        | `bucket` NEON_STORAGE_BUCKET · `endpoint` AWS_ENDPOINT_URL_S3 · `accessKeyId` AWS_ACCESS_KEY_ID · `secretAccessKey` AWS_SECRET_ACCESS_KEY                                                             |
| Other S3-compatible  | `"s3Compatible"`       | `bucket` · `endpoint` · `accessKeyId` · `secretAccessKey`                                                                                                                                             |

### Other frameworks

`router.handlers.GET` and `.POST` take a Web `Request` and return a `Response`, so SvelteKit, Remix, Astro, Hono, Elysia, Nuxt, Bun and Workers mount them directly. Express, Fastify and Next.js Pages need `toExpressHandler`, `toFastifyHandler` or `toNextJsPagesHandler` from `pushduck/adapters`. Read the framework's page before writing its route: `dist/docs/integrations/<framework>.md` in the package.

## 3. Client

`lib/upload-client.ts`, for React:

```ts
import { createUploadClient } from "pushduck/client";
import type { AppRouter } from "@/app/api/upload/route"; // `import type`: a plain import can ship server code

export const upload = createUploadClient<AppRouter>({
  endpoint: "/api/upload",
});
```

In a component, with `"use client"` in Next.js:

```tsx
import { upload } from "@/lib/upload-client";

export function PhotoUpload() {
  const { uploadFiles, files, isUploading } = upload.imageUpload();

  return (
    <>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        disabled={isUploading}
        onChange={(e) => uploadFiles(Array.from(e.target.files ?? []))}
      />
      {files.map((file) => (
        <p key={file.id}>
          {file.name}:{" "}
          {file.status === "error" ? file.error : `${file.progress}%`}
        </p>
      ))}
    </>
  );
}
```

A finished file has `storagePath` and `presignedUrl`; a failed one has `error` and `errorCode`. Vue, Svelte, Solid and React Native use the same router type, from `pushduck/vue`, `/svelte`, `/solid` and `/react-native`.

## 4. Bucket CORS

The browser talks to the bucket, so the bucket must allow the app's origins. Skipping this is the most common reason a correct setup fails, and neither types nor a build will show it.

```bash
npx @pushduck/cli@latest cors check --origin http://localhost:3000 https://app.example.com
npx @pushduck/cli@latest cors apply --origin http://localhost:3000 https://app.example.com --yes
```

`apply` adds the origins and keeps existing rules. Ask before running it on a production bucket. By hand, the rule needs `PUT` and `GET` from those origins and must expose `ETag`.

The credentials need `PutObject`, `GetObject` and `DeleteObject`: completing an upload reads the object back, and deletes one that breaks the route's rules.

## 5. Verify

A passing build does not mean uploads work.

1. `npx @pushduck/cli@latest test --origin <where the app runs>` writes a small file, reads it back, deletes it and checks CORS. It exits 0 only when an upload would work, and otherwise prints the fix.
2. Run the app and upload a file. It should reach `success`, and the object should be in the bucket under the expected key.
3. If a step fails, stop and fix it; don't report success. A CORS or bare network error on the `PUT` is step 4: compare the exact origin, port included. An `errorCode` has a page with its fix, `dist/docs/errors/<code>.md` in the package or `https://pushduck.org/errors/<code>`.
4. Without real credentials, say which of these you could not check, and what the user has to run.

## 6. Leave a note for the next session

If the project's `AGENTS.md` or `CLAUDE.md` has no pushduck note (`init` adds one), add this:

```md
Uploads use pushduck. Before changing upload code, read the page you need from
`node_modules/pushduck/dist/docs/llms.txt`. It matches the installed version,
which may differ from what you remember.
```
