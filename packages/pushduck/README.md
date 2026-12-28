# pushduck

[![NPM Version](https://img.shields.io/npm/v/pushduck?style=flat&colorA=18181B&colorB=374151)](https://www.npmjs.com/package/pushduck)
[![NPM Downloads](https://img.shields.io/npm/dm/pushduck?style=flat&colorA=18181B&colorB=374151)](https://www.npmjs.com/package/pushduck)
[![Bundle Size](https://img.shields.io/bundlephobia/minzip/pushduck?style=flat&colorA=18181B&colorB=374151)](https://bundlephobia.com/package/pushduck)
[![GitHub Stars](https://img.shields.io/github/stars/abhay-ramesh/pushduck?style=flat&colorA=18181B&colorB=374151)](https://github.com/abhay-ramesh/pushduck)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue?style=flat&colorA=18181B&colorB=3178C6)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat&colorA=18181B&colorB=F59E0B)](https://opensource.org/licenses/MIT)

File uploads straight from the browser to your own bucket: AWS S3, Cloudflare R2, Google Cloud Storage, DigitalOcean Spaces, MinIO, Neon, or anything that speaks S3.

Your server decides who may upload what, and signs. The file never passes through it.

- **Typed from end to end.** Routes and what your middleware returns are typed in the client.
- **Any server** that speaks `Request` and `Response`: Next.js, Hono, SvelteKit, Remix, Astro, Nuxt, Bun, Workers. Express, Fastify and the Next.js Pages Router have adapters. There are [Go](https://pushduck.org/docs/integrations/golang) and [Python](https://pushduck.org/docs/integrations/python) servers too.
- **React, Vue, Svelte, Solid and React Native** clients, with progress, speed, time left and cancel.
- **Large files** are sent in parts, retried, and can resume after a reload.
- **One dependency**, `aws4fetch`. No AWS SDK.

## Quick start

In a Next.js app, one command writes everything below, checks your bucket and offers to let your site upload to it:

```bash
npx @pushduck/cli@latest init
```

With a coding agent, in any framework: "Follow https://pushduck.org/skill.md". By hand:

```bash
npm install pushduck
```

**1. The storage**

```typescript
// lib/upload-config.ts
import { createUploadConfig } from "pushduck/server";

export const { upload, storage } = createUploadConfig()
  // A function, so `next build` runs without credentials.
  .provider("aws", () => ({
    bucket: process.env.S3_BUCKET,
    region: process.env.AWS_REGION,
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  }))
  .build();
```

**2. The route**

```typescript
// app/api/upload/route.ts
import { UploadError } from "pushduck/server";
import { getCurrentUser } from "@/lib/auth"; // your own sign-in check
import { upload } from "@/lib/upload-config";

const router = upload.createRouter({
  photos: upload
    .image()
    .accept(["image/jpeg", "image/png", "image/webp"])
    .maxSize("5MB")
    .maxFiles(10)
    .middleware(async ({ req }) => {
      const user = await getCurrentUser(req);
      if (!user) throw new UploadError("UNAUTHORIZED", "Sign in to upload");
      return { userId: user.id };
    })
    .paths({
      prefix: ({ metadata }) => `users/${metadata.userId}`,
      name: "unique", // photo-k3x9m2a7qp.jpg: no upload replaces another
    })
    .onComplete(async ({ storagePath, metadata }) => {
      // Runs once the file is stored. Save storagePath: it never expires.
      console.log(metadata.userId, "uploaded", storagePath);
    }),
});

export const { GET, POST } = router.handlers;
export type AppRouter = typeof router;
```

**3. The client**

```typescript
// lib/upload-client.ts
import { createUploadClient } from "pushduck/client";
import type { AppRouter } from "@/app/api/upload/route";

export const upload = createUploadClient<AppRouter>({
  endpoint: "/api/upload",
});
```

**4. A component**

```tsx
// components/photo-upload.tsx
"use client";
import { upload } from "@/lib/upload-client";

export function PhotoUpload() {
  const { uploadFiles, files, isUploading } = upload.photos();

  return (
    <>
      <input
        type="file"
        accept="image/*"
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

**5. The bucket's CORS**

Browsers upload to the bucket directly, so it has to allow your app's origin. This reads the environment variables above and adds the rule:

```bash
npx @pushduck/cli@latest cors apply --origin http://localhost:3000 https://app.example.com
```

## What the server enforces

These hold even if someone calls your route with their own script:

| Rule            | Set with        | How it holds                                                                             |
| --------------- | --------------- | ---------------------------------------------------------------------------------------- |
| Who may upload  | `.middleware()` | Runs before anything is signed                                                           |
| Number of files | `.maxFiles()`   | The whole request is refused                                                             |
| File size       | `.maxSize()`    | Checked, then signed, so storage refuses any other size                                  |
| File type       | `.accept()`     | Checked on the declared type, then on the stored object, which is deleted if it is wrong |
| Object key      | `.paths()`      | Built and sealed by the server. The client can't choose it                               |

[What the server enforces](https://pushduck.org/docs/guides/security/what-is-enforced) also lists what is left to you, such as looking inside a file.

## For coding agents

The docs for the installed version are in the package. Start at `node_modules/pushduck/dist/docs/llms.txt`, an index with one line per page. To set pushduck up in a project, follow `node_modules/pushduck/skills/pushduck/SKILL.md`, or https://pushduck.org/skill.md before it is installed.

## Learn more

- [Quick start](https://pushduck.org/docs/quick-start)
- [Storage providers](https://pushduck.org/docs/providers): the options and environment variables for each
- [Framework guides](https://pushduck.org/docs/integrations)
- [Large files](https://pushduck.org/docs/guides/large-files)
- [Server-side storage](https://pushduck.org/docs/api/storage): list, delete and sign downloads with `storage`
- [Error codes](https://pushduck.org/docs/errors): what each means and how to fix it
- [Limitations](https://pushduck.org/docs/limitations)

Questions and bugs: [GitHub issues](https://github.com/abhay-ramesh/pushduck/issues).

## License

MIT
