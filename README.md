# Pushduck - Universal S3 File Upload Library

![Banner](./docs/public/banner.png)

[![NPM Version](https://img.shields.io/npm/v/pushduck?style=flat&colorA=18181B&colorB=374151)](https://www.npmjs.com/package/pushduck)
[![NPM Downloads](https://img.shields.io/npm/dm/pushduck?style=flat&colorA=18181B&colorB=374151)](https://www.npmjs.com/package/pushduck)
[![Bundle Size](https://img.shields.io/bundlephobia/minzip/pushduck?style=flat&colorA=18181B&colorB=374151)](https://bundlephobia.com/package/pushduck)
[![GitHub Stars](https://img.shields.io/github/stars/abhay-ramesh/pushduck?style=flat&colorA=18181B&colorB=374151)](https://github.com/abhay-ramesh/pushduck)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue?style=flat&colorA=18181B&colorB=3178C6)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat&colorA=18181B&colorB=F59E0B)](https://opensource.org/licenses/MIT)
[![CI/CD](https://img.shields.io/github/actions/workflow/status/abhay-ramesh/pushduck/ci.yml?style=flat&colorA=18181B&colorB=374151)](https://github.com/abhay-ramesh/pushduck/actions)
[![Discord](https://img.shields.io/badge/Discord-Join%20Community-7289DA?style=flat&colorA=18181B&colorB=7289DA)](https://pushduck.org/discord)
[![Twitter](https://img.shields.io/badge/Twitter-Share%20on%20Twitter-1DA1F2?style=flat&colorA=18181B&colorB=1DA1F2)](https://twitter.com/intent/tweet?text=Just%20discovered%20%40pushduck%20-%20the%20fastest%20way%20to%20add%20file%20uploads%20to%20any%20web%20app!%20🦆%20https%3A//github.com/abhay-ramesh/pushduck)

**Add file uploads to any web application. Secure, edge-ready.**

Upload files directly to S3-compatible storage. No AWS SDK. Works with Next.js, React, Express, Fastify, and more. Built by [Abhay Ramesh](https://github.com/abhay-ramesh).

## Sponsors ❤️

<p align="">
<!-- CURRENT_SPONSORS_START -->
<!-- CURRENT_SPONSORS_END -->
</p>

<p align="">
<!-- PAST_SPONSORS_START -->
<a href="https://github.com/cschmatzler">
  <img src="https://github.com/cschmatzler.png?s=48" width="48" height="48" style="border-radius:50%;" />
</a>
<!-- PAST_SPONSORS_END -->
</p>

> Thank you to all our sponsors for supporting the project 💙

## Features

- **Fast** - Optimized bundles with tree-shaking support
- **Lightweight** - No heavy AWS SDK bloat, minimal dependencies
- **Type Safe** - Full TypeScript support with intelligent inference
- **Multi-Provider** - AWS S3, Cloudflare R2, Google Cloud Storage, DigitalOcean Spaces, MinIO, Neon Object Storage
- **Framework Agnostic** - Next.js, Express, Fastify, and more
- **Modern React** - Hooks and utilities for easy integration
- **Secure** - Presigned URLs, CORS handling, file validation
- **Edge Runtime** - Runs on Vercel Edge, Cloudflare Workers, and more
- **Large Files** - Sent in parts, retried, and resumable after a reload
- **Progress Tracking** - Real-time progress, upload speed, and ETA estimation
- **Lifecycle Callbacks** - Complete upload control with `onStart`, `onProgress`, `onComplete`, and `onError`
- **Unopinionated** - You control auth, processing, and storage lifecycle
- **Storage Operations** - Complete file management API (list, delete, metadata)
- **Production Ready** - Used in production by many applications

## Quick Start

### Installation

```bash
npm install pushduck
# or
pnpm add pushduck
# or
yarn add pushduck
```

### Set up with an AI agent

Paste this into Claude Code, Cursor, Codex or any coding agent:

```text
Add file uploads to this project with pushduck. Read https://pushduck.org/skill.md and follow it.
```

Or install the skill so your agent uses it whenever uploads come up: `npx skills add abhay-ramesh/pushduck`. The skill lives in [`skills/pushduck/SKILL.md`](skills/pushduck/SKILL.md); the docs are also served as markdown at [pushduck.org/llms.txt](https://pushduck.org/llms.txt).

### Set up by hand

In a Next.js app, `npx @pushduck/cli init` writes all of this for you.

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
npx @pushduck/cli cors apply --origin http://localhost:3000 https://app.example.com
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

[The docs](https://pushduck.org/docs/guides/security/what-is-enforced) also list what is left to you, such as looking inside a file.

## Server-side storage

`storage`, from the same config, works with the files after they are uploaded:

```typescript
import { storage } from "@/lib/upload-config";

const files = await storage.list.files({ prefix: "users/42/", maxFiles: 50 });
const info = await storage.metadata.getInfo("users/42/photo.jpg");
const url = await storage.download.presignedUrl("users/42/photo.jpg", 3600);
await storage.delete.file("users/42/photo.jpg");
```

## Documentation

- **[Getting Started](https://pushduck.org/docs/quick-start)** - Complete setup guide
- **[Philosophy & Scope](https://pushduck.org/docs/philosophy)** - What we do (and don't do)
- **[API Reference](https://pushduck.org/docs/api)** - Full API documentation
- **[Examples](https://pushduck.org/docs/examples)** - Real-world examples
- **[Providers](https://pushduck.org/docs/providers)** - S3, R2, Spaces, MinIO, Neon Object Storage
- **[Security](https://pushduck.org/docs/guides/security/authentication)** - Security best practices

## Architecture

Pushduck follows a **secure-by-default** architecture:

```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│   Your Client   │    │   Your Server   │    │   S3 Storage    │
│                 │    │                 │    │                 │
│ 1. Request URL  │───▶│ 2. Validate &   │    │                 │
│                 │    │    sign request │    │                 │
│ 3. Receive URL  │◀───│                 │    │                 │
│                 │    │                 │    │                 │
│                 │    └─────────────────┘    │                 │
│ 4. Upload file  │──────────────────────────▶│                 │
│    directly     │      (server bypassed)    │                 │
└─────────────────┘                           └─────────────────┘
```

- **Client** never sees your AWS credentials
- **Server** validates, then generates a secure time-limited URL
- **Files** upload directly from client to S3 — no server bandwidth used
- **Edge Compatible** - runs anywhere modern JavaScript runs

## Framework Support

Pushduck works with all major frameworks:

- **Next.js** - App Router, Pages Router
- **Express** - RESTful APIs
- **Fastify** - High-performance APIs
- **Remix** - Full-stack React
- **SvelteKit** - Svelte applications
- **Nuxt** - Vue applications
- **Astro** - Static site generation
- **Hono** - Edge runtime APIs

It speaks the Web's `Request` and `Response`, so other frameworks work too: see the [framework guides](https://pushduck.org/docs/integrations). On the client there are bindings for React, Vue, Svelte, Solid and React Native.

## Packages

| Package                               | What it is                                          |
| ------------------------------------- | --------------------------------------------------- |
| [`pushduck`](packages/pushduck)       | The library: server, clients and framework adapters |
| [`@pushduck/cli`](packages/cli)       | Sets up a Next.js app, checks credentials and CORS  |
| [`@pushduck/ui`](packages/ui)         | React components, installed through shadcn          |
| [`pushduck-go`](packages/pushduck-go) | The server, in Go                                   |
| [`pushduck-py`](packages/pushduck-py) | The server, in Python                               |

## Contributing

We love contributions! Please read our [Contributing Guide](CONTRIBUTING.md) to get started.

### Quick Setup

```bash
git clone https://github.com/abhay-ramesh/pushduck.git
cd pushduck
bun install
bun run dev
```

### Development Scripts

```bash
bun run dev              # Start development servers
bun run build            # Build all packages
bun run test             # Run test suite
bun run lint             # Lint code
bun run type-check       # TypeScript type checking
bun run format           # Format code
```

## License

MIT © [Abhay Ramesh](https://github.com/abhay-ramesh)

## Acknowledgments

Built using:

- [TypeScript](https://www.typescriptlang.org/)
- [aws4fetch](https://github.com/mhart/aws4fetch) - Lightweight AWS signing (the secret sauce!)

## Support

- **Star us on GitHub** — it helps!
- **Report bugs** — [Create an issue](https://github.com/abhay-ramesh/pushduck/issues)
- **Request features** — [Start a discussion](https://github.com/abhay-ramesh/pushduck/discussions)
- **Contact** — [ramesh.abhay14@gmail.com](ramesh.abhay14@gmail.com)

---

<div align="center">
  <strong>Built by <a href="https://github.com/abhay-ramesh">Abhay Ramesh</a></strong>
  <br>
  <a href="https://github.com/abhay-ramesh/pushduck">GitHub</a> •
  <a href="https://pushduck.org">Documentation</a> •
  <a href="https://pushduck.org/discord">Discord</a> •
  <a href="https://twitter.com/abhayramesh">Twitter</a>
</div>
