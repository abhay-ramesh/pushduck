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

Upload files directly to S3-compatible storage with just 3 lines of code. No heavy AWS SDK dependencies - works with Next.js, React, Express, Fastify, and more. Built by [Abhay Ramesh](https://github.com/abhay-ramesh).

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
- **Multi-Provider** - AWS S3, Cloudflare R2, DigitalOcean Spaces, MinIO, Neon Object Storage
- **Framework Agnostic** - Next.js, Express, Fastify, and more
- **Modern React** - Hooks and utilities for easy integration
- **Secure** - Presigned URLs, CORS handling, file validation
- **Edge Runtime** - Runs on Vercel Edge, Cloudflare Workers, and more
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

### Setup (3 Steps)

**Step 1: Create API Route** (`app/api/upload/route.ts`)

```typescript
import { createUploadConfig } from "pushduck/server";

const { upload } = createUploadConfig()
  .provider("aws", {
    bucket: process.env.AWS_BUCKET_NAME!,
    region: process.env.AWS_REGION!,
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
  })
  .build();

const router = upload.createRouter({
  imageUpload: upload.image().maxSize("5MB"),
});

export const { GET, POST } = router.handlers;
export type AppRouter = typeof router;
```

**Step 2: Create Upload Client** (`lib/upload-client.ts`)

```tsx
import { createUploadClient } from "pushduck/client";
import type { AppRouter } from "@/app/api/upload/route";

export const upload = createUploadClient<AppRouter>({
  endpoint: "/api/upload",
});
```

**Step 3: Use in Component** (`app/upload.tsx`)

```tsx
"use client";
import { upload } from "@/lib/upload-client";

export default function Upload() {
  const { uploadFiles, files, isUploading } = upload.imageUpload();

  return (
    <div>
      <input
        type="file"
        multiple
        accept="image/*"
        onChange={(e) => uploadFiles(Array.from(e.target.files || []))}
        disabled={isUploading}
      />

      {files.map((file) => (
        <div key={file.id}>
          {file.name} - {file.progress}%
          {file.status === "success" && (
            <img src={file.presignedUrl} alt={file.name} />
          )}
        </div>
      ))}
    </div>
  );
}
```

**Done!** 3 files, ~50 lines of code, production-ready uploads.

## Advanced Features

### Storage Operations API

```typescript
import { createStorage, createUploadConfig } from "pushduck/server";

const { config } = createUploadConfig()
  .provider("aws", { bucket: "my-bucket", region: "us-east-1" })
  .build();

const storage = createStorage(config);

// List files with filtering
const files = await storage.list.files({
  prefix: "uploads/",
  maxFiles: 50,
  sortBy: "modified",
});

// Get file metadata
const fileInfo = await storage.metadata.getInfo("uploads/image.jpg");
console.log(fileInfo.size, fileInfo.lastModified, fileInfo.contentType);

// Delete operations
await storage.delete.file("uploads/old-file.jpg");
await storage.delete.byPrefix("temp/"); // Delete all files with prefix
await storage.delete.files(["file1.jpg", "file2.pdf"]); // Batch delete

// Generate download URLs
const downloadUrl = await storage.download.presignedUrl(
  "uploads/document.pdf",
  3600,
);

// Advanced listing with pagination
for await (const batch of storage.list.paginatedGenerator({ pageSize: 100 })) {
  console.log(`Processing ${batch.length} files`);
  // Process large datasets efficiently
}

// Filter by file properties
const images = await storage.list.byExtension("jpg", "photos/");
const largeFiles = await storage.list.bySize(1024 * 1024); // Files > 1MB
const recentFiles = await storage.list.byDate(new Date("2024-01-01"));
```

## Documentation

- **[Getting Started](https://pushduck.org/docs/quick-start)** - Complete setup guide
- **[Philosophy & Scope](https://pushduck.org/docs/philosophy)** - What we do (and don't do)
- **[API Reference](https://pushduck.org/docs/api)** - Full API documentation
- **[Examples](https://pushduck.org/docs/examples)** - Real-world examples
- **[Providers](https://pushduck.org/docs/providers)** - S3, R2, Spaces, MinIO, Neon Object Storage
- **[Security](https://pushduck.org/docs/guides/security/authentication)** - Security best practices

## Why Pushduck?

### Before Pushduck

```typescript
// 200+ lines of boilerplate code
// Heavy AWS SDK dependencies (2MB+ bundle size)
// Manual presigned URL generation
// CORS configuration headaches
// Security vulnerabilities
// Framework-specific implementations
```

### After Pushduck

```typescript
// 3 lines of code + lightweight (no heavy AWS SDK)
const { uploadFiles } = upload.imageUpload();
await uploadFiles(selectedFiles);
```

## Lightweight Architecture

Unlike other solutions that bundle the entire AWS SDK (2MB+), Pushduck uses **[aws4fetch](https://github.com/mhart/aws4fetch)** - a tiny, zero-dependency AWS request signer that works everywhere:

- **Tiny Bundle** - Only 1 dependency, works on edge runtimes
- **Zero Dependencies** - `aws4fetch` has no dependencies itself
- **Edge Compatible** - Runs on Vercel Edge, Cloudflare Workers, Deno Deploy
- **Modern Fetch** - Uses native `fetch()` API, no legacy HTTP clients
- **Tree Shakeable** - Only import what you need

```typescript
// What you get with Pushduck
import { createUploadConfig } from "pushduck/server"; // ~5KB
// vs other solutions
import { S3Client } from "@aws-sdk/client-s3"; // ~500KB+
```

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

## Advanced Usage

### Custom Configuration

```typescript
import { createUploadConfig } from "pushduck/server";

const { upload } = createUploadConfig()
  .provider("aws", {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
    region: process.env.AWS_REGION!,
    bucket: process.env.AWS_S3_BUCKET_NAME!,
  })
  .defaults({
    maxFileSize: "10MB",
    acl: "public-read",
  })
  .paths({ prefix: "uploads" })
  .security({
    allowedOrigins: ["https://yourdomain.com"],
    rateLimiting: {
      maxUploads: 10,
      windowMs: 60000, // 1 minute
    },
  })
  .hooks({
    onUploadComplete: async ({ file, url, metadata }) => {
      // Save to database, send notifications, etc.
      console.log(`Upload complete: ${file.name} -> ${url}`);
    },
  })
  .build();

const router = upload.createRouter({
  imageUpload: upload
    .image()
    .maxSize("5MB")
    .accept(["image/jpeg", "image/png", "image/webp"])
    .middleware(async ({ file, metadata }) => {
      // Add authentication and user context
      const user = await authenticateUser(req);
      return {
        ...metadata,
        userId: user.id,
        uploadedAt: new Date().toISOString(),
      };
    }),
});
```

### Framework Adapters

```typescript
// Next.js App Router (default)
import { createUploadConfig } from "pushduck/server";
```

### Multiple Providers

```typescript
// AWS S3
const { upload: awsUpload } = createUploadConfig()
  .provider("aws", {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
    region: process.env.AWS_REGION!,
    bucket: process.env.AWS_S3_BUCKET_NAME!,
  })
  .build();

// Cloudflare R2 (S3-compatible)
const { upload: r2Upload } = createUploadConfig()
  .provider("cloudflareR2", {
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID!,
    accessKeyId: process.env.CLOUDFLARE_ACCESS_KEY_ID!,
    secretAccessKey: process.env.CLOUDFLARE_SECRET_ACCESS_KEY!,
    bucket: process.env.CLOUDFLARE_BUCKET_NAME!,
    region: "auto",
  })
  .build();

// DigitalOcean Spaces (S3-compatible)
const { upload: spacesUpload } = createUploadConfig()
  .provider("digitalOceanSpaces", {
    accessKeyId: process.env.DO_SPACES_ACCESS_KEY_ID!,
    secretAccessKey: process.env.DO_SPACES_SECRET_ACCESS_KEY!,
    region: process.env.DO_SPACES_REGION!,
    bucket: process.env.DO_SPACES_BUCKET_NAME!,
  })
  .build();

// MinIO (S3-compatible)
const { upload: minioUpload } = createUploadConfig()
  .provider("minio", {
    endpoint: process.env.MINIO_ENDPOINT!,
    accessKeyId: process.env.MINIO_ACCESS_KEY_ID!,
    secretAccessKey: process.env.MINIO_SECRET_ACCESS_KEY!,
    bucket: process.env.MINIO_BUCKET_NAME!,
    useSSL: false,
  })
  .build();

// Neon Object Storage (S3-compatible, branches with your database)
const { upload: neonUpload } = createUploadConfig()
  .provider("neonStorage", {
    endpoint: process.env.AWS_ENDPOINT_URL_S3!,
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
    bucket: process.env.NEON_STORAGE_BUCKET!,
  })
  .build();
```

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

## Packages

| Package        | Description      | Version                                                   |
| -------------- | ---------------- | --------------------------------------------------------- |
| `pushduck`     | Core library     | ![NPM Version](https://img.shields.io/npm/v/pushduck)     |
| `@pushduck/ui` | React components | ![NPM Version](https://img.shields.io/npm/v/@pushduck/ui) |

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
bun run format           # Format code with Prettier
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
