# Pushduck

[![NPM Version](https://img.shields.io/npm/v/pushduck?style=flat&colorA=18181B&colorB=374151)](https://www.npmjs.com/package/pushduck)
[![NPM Downloads](https://img.shields.io/npm/dm/pushduck?style=flat&colorA=18181B&colorB=374151)](https://www.npmjs.com/package/pushduck)
[![Bundle Size](https://img.shields.io/bundlephobia/minzip/pushduck?style=flat&colorA=18181B&colorB=374151)](https://bundlephobia.com/package/pushduck)
[![GitHub Stars](https://img.shields.io/github/stars/abhay-ramesh/pushduck?style=flat&colorA=18181B&colorB=374151)](https://github.com/abhay-ramesh/pushduck)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue?style=flat&colorA=18181B&colorB=3178C6)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat&colorA=18181B&colorB=F59E0B)](https://opensource.org/licenses/MIT)
[![Discord](https://img.shields.io/badge/Discord-Join%20Community-7289DA?style=flat&colorA=18181B&colorB=7289DA)](https://discord.gg/pushduck)
[![Twitter](https://img.shields.io/badge/Twitter-Share%20on%20Twitter-1DA1F2?style=flat&colorA=18181B&colorB=1DA1F2)](https://twitter.com/intent/tweet?text=Just%20discovered%20%40pushduck%20-%20the%20fastest%20way%20to%20add%20file%20uploads%20to%20any%20web%20app!%20🦆%20https%3A//github.com/abhay-ramesh/pushduck)

![](https://pushduck.org/banner.png)

**Pushduck** is a type-safe file upload library for Next.js applications with S3-compatible storage providers. Built with modern React patterns and comprehensive TypeScript support.

## Features

- **Easy Integration**: Straightforward setup with Next.js App Router
- **Config-Aware Architecture**: Type-safe configuration with multiple provider support
- **Type Safety**: Full TypeScript support with schema validation
- **Progress Tracking**: Real-time upload progress with comprehensive state management
- **Lifecycle Callbacks**: Complete upload lifecycle with `onStart`, `onProgress`, `onComplete`, and `onError`
- **Error Handling**: Typed errors with stable codes, and per-part retries for large files
- **Cancellation**: Cancel one file or the whole batch
- **Multi-Provider**: AWS S3, Cloudflare R2, DigitalOcean Spaces, MinIO, Neon Object Storage, and more
- **Security**: Private/public bucket support with presigned URLs
- **Validation**: Built-in file type, size, and custom validation
- **Modern**: Built for React 18+ and Next.js App Router

## Installation

```bash
# Using npm
npm install pushduck

# Using yarn
yarn add pushduck

# Using pnpm
pnpm add pushduck
```

## Quick Start

### 1. Configure Your Upload Settings

```typescript
// lib/upload.ts
import { createUploadConfig } from 'pushduck/server';

// One config serves your upload routes (`upload`) and server-side storage
// calls (`storage`). Options passed as a function are read on the first
// upload, not at import, so `next build` runs without credentials.
export const { upload, storage, isConfigured } = createUploadConfig()
  .provider("aws", () => ({
    bucket: process.env.AWS_BUCKET_NAME,
    region: process.env.AWS_REGION,
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  }))
  .defaults({ acl: 'public-read' })
  .paths({ prefix: 'uploads' })
  .build();

// Create router with your upload routes
const router = upload.createRouter({
  imageUpload: upload.image().maxSize('5MB'),
  documentUpload: upload.file({ maxSize: '10MB' }),
  avatarUpload: upload.image().maxSize('2MB').middleware(async ({ metadata }) => ({
    ...metadata,
    userId: metadata.userId || 'anonymous',
  })),
});

export { router };
export type AppRouter = typeof router;
```

### 2. Create API Route

```typescript
// app/api/upload/route.ts
import { router } from '@/lib/upload';

export const { GET, POST } = router.handlers;
```

### 3. Use in Your Components

```typescript
// app/upload/page.tsx
'use client';

import { useUpload } from 'pushduck/client';
import type { AppRouter } from '@/lib/upload';

export default function UploadPage() {
  const { uploadFiles, files, isUploading, errors, reset } = useUpload<AppRouter>('imageUpload', {
    endpoint: '/api/upload', // where you mounted the route; defaults to /api/s3-upload
  });

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(e.target.files || []);
    // Optional: Pass client-side metadata
    uploadFiles(selectedFiles, {
      albumId: 'vacation-2025',
      tags: ['summer'],
      visibility: 'private'
    });
  };

  return (
    <div className="p-6">
      <input
        type="file"
        multiple
        accept="image/*"
        onChange={handleFileSelect}
        disabled={isUploading}
        className="mb-4"
      />

      {files.map((file) => (
        <div key={file.id} className="mb-2 p-2 border rounded">
          <div className="flex justify-between items-center">
            <span className="font-medium">{file.name}</span>
            <span className="text-sm text-gray-500">{file.status}</span>
          </div>
          
          <div className="w-full bg-gray-200 rounded-full h-2 mt-2">
            <div 
              className="bg-blue-600 h-2 rounded-full transition-all"
              style={{ width: `${file.progress}%` }}
            />
          </div>
          
          {file.status === 'success' && file.presignedUrl && (
            <a 
              href={file.presignedUrl} 
              target="_blank" 
              rel="noopener noreferrer"
              className="text-blue-600 hover:underline text-sm"
            >
              View uploaded file
            </a>
          )}
          
          {file.status === 'error' && (
            <p className="text-red-600 text-sm mt-1">Error: {file.error}</p>
          )}
        </div>
      ))}

      {errors.map((message) => (
        <p key={message} className="text-red-600 text-sm">{message}</p>
      ))}

      <button 
        onClick={reset} 
        disabled={isUploading}
        className="px-4 py-2 bg-gray-500 text-white rounded disabled:opacity-50"
      >
        Reset
      </button>
    </div>
  );
}
```

## Upload Lifecycle Callbacks

Pushduck provides comprehensive callback support for handling the complete upload lifecycle:

```typescript
const { uploadFiles } = useUpload<AppRouter>('imageUpload', {
  endpoint: '/api/upload',

  // Called once the server has accepted the request
  onStart: (files) => {
    console.log(`Starting upload of ${files.length} files`);
    setUploadStarted(true);
  },
  
  // Called with progress updates (0-100)
  onProgress: (progress) => {
    console.log(`Progress: ${progress}%`);
    setProgress(progress);
  },
  
  // Called when the batch settles, with the files that uploaded
  onComplete: (results) => {
    console.log('Upload complete!', results);
    setUploadStarted(false);
    // Update your UI with uploaded file URLs
  },
  
  // Called for each failed file, or once if the request is rejected
  onError: (error) => {
    console.error('Upload failed:', error.message);
    setUploadStarted(false);
    // Show error message to user
  },
});
```

### Callback Execution Order

The callbacks follow a predictable sequence:

- **Successful uploads**: `onStart` → `onProgress(0)` → `onProgress(n)` → `onComplete`
- **Request errors** (rejected auth, server unreachable): Only `onError` is called, once
- **File errors** (size limits, file types, failed transfers): `onStart` → `onProgress(0)` → `onError` for each failed file. `onComplete` still runs with the files that uploaded

### Using onStart for Better UX

The `onStart` callback is perfect for:

```typescript
onStart: (files) => {
  // Show loading state
  setIsUploading(true);
  
  // Display file list being uploaded
  setUploadingFiles(files);
  
  // Show toast notification
  toast.info(`Uploading ${files.length} files...`);
  
  // Disable form submission
  setFormDisabled(true);
}
```

## Configuration

### Provider Setup

Each provider's options can be passed as an object, validated immediately, or
as a function, `() => ({ ... })`, read and validated on first use. Prefer the
function when the values come from the environment.

#### AWS S3

```typescript
createUploadConfig().provider("aws", {
  bucket: 'your-bucket',
  region: 'us-east-1',
  accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
})
```

#### Cloudflare R2

```typescript
createUploadConfig().provider("cloudflareR2", {
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID!,
  bucket: process.env.R2_BUCKET!,
  accessKeyId: process.env.CLOUDFLARE_R2_ACCESS_KEY_ID!,
  secretAccessKey: process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY!,
  region: 'auto',
})
```

#### DigitalOcean Spaces

```typescript
createUploadConfig().provider("digitalOceanSpaces", {
  region: 'nyc3',
  bucket: 'your-space',
  accessKeyId: process.env.DO_SPACES_ACCESS_KEY_ID!,
  secretAccessKey: process.env.DO_SPACES_SECRET_ACCESS_KEY!,
})
```

#### MinIO

```typescript
createUploadConfig().provider("minio", {
  endpoint: 'localhost:9000',
  bucket: 'your-bucket',
  accessKeyId: process.env.MINIO_ACCESS_KEY_ID!,
  secretAccessKey: process.env.MINIO_SECRET_ACCESS_KEY!,
  useSSL: false,
})
```

#### Neon Object Storage

```typescript
createUploadConfig().provider("neonStorage", {
  endpoint: process.env.AWS_ENDPOINT_URL_S3!, // Branch storage endpoint
  bucket: process.env.NEON_STORAGE_BUCKET!,
  accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
  // region is read from the endpoint hostname
})
```

### Advanced Configuration

#### File Validation

Limits are set on each route:

```typescript
upload.file()
  .accept(['image/*', 'application/pdf'])
  .maxSize('10MB')
  .maxFiles(5);
```

#### Path Configuration

A key is `{global prefix}/{route prefix}/{name}`. Set the global prefix on the
config, and the rest on each route, after its middleware so `metadata` is typed:

```typescript
createUploadConfig().paths({ prefix: 'uploads' });

upload.image()
  .middleware(async ({ req }) => ({ userId: await getUserId(req) }))
  .paths({
    prefix: ({ metadata }) => `users/${metadata.userId}`,
    name: 'unique', // 'original' (default) | 'unique' | (ctx) => string
  });
// → uploads/users/42/photo-k3x9m2a7qp.jpg
```

Every segment is sanitised, and a key that would escape its folder (`..`, an
empty segment, an absolute path) fails that file instead of being signed.

#### Lifecycle Hooks

Hooks run on the server and are set on each route:

```typescript
upload.file()
  .onStart(async ({ file }) => {
    console.log(`Starting upload: ${file.name}`);
  })
  .onComplete(async ({ file, storagePath }) => {
    console.log(`Upload complete: ${file.name} -> ${storagePath}`);
    // Save storagePath to your database, send notifications, etc.
  })
  .onError(async ({ file, error }) => {
    console.error(`Upload failed: ${file.name}`, error);
    // Log error, send alerts, etc.
  });
```

## API Reference

### Router Schema Methods

```typescript
// Image validation
upload.image().maxSize('5MB')

// File validation
upload.file({ maxSize: '10MB', allowedTypes: ['application/pdf'] })

// Custom validation
upload.file().refine(
  ({ file }) => file.name.length <= 100,
  'Filename must be 100 characters or less'
)

// Middleware for metadata
upload.image().middleware(async ({ file, metadata }) => ({
  ...metadata,
  processedAt: new Date().toISOString(),
}))

// Route-specific paths
upload.image()
  .middleware(async ({ req }) => ({ userId: await getUserId(req) }))
  .paths({ prefix: ({ metadata }) => `avatars/${metadata.userId}`, name: 'unique' })

// Lifecycle hooks per route
upload.image()
  .middleware(async ({ req }) => ({ userId: await getUserId(req) }))
  .onComplete(async ({ publicUrl, metadata }) => {
    await updateUserAvatar(metadata.userId, publicUrl);
  })
```

### Client Hooks

#### useUpload Hook

```typescript
const {
  uploadFiles,       // (files, metadata?) => Promise<S3UploadedFile[]>, never rejects
  uploadFilesAsync,  // same, but rejects if the whole request fails
  files,             // S3UploadedFile[] - reactive file state
  isUploading,       // boolean
  progress,          // number, 0-100 across all files
  uploadSpeed,       // number, bytes per second
  eta,               // number, seconds remaining
  errors,            // string[] - request failures; a file's own is on file.error
  cancel,            // (fileId: string) => void
  cancelAll,         // () => void
  reset,             // () => void
} = useUpload<AppRouter>('imageUpload', {
  endpoint: '/api/upload',
  onComplete: (results) => console.log('Success:', results),
  onError: (error) => console.error(error.code, error.message),
});
```

#### useUploadRoute Hook

The same hook under its original name. Its options also accept `multipart`, for tuning large uploads:

```typescript
const { uploadFiles, progress } = useUploadRoute<AppRouter>('videoUpload', {
  endpoint: '/api/upload',
  multipart: { concurrency: 6 },
  onProgress: (progress) => console.log(`${progress}%`),
});
```

### Upload Client

To set the endpoint once and access routes as properties, create an upload client:

```typescript
import { createUploadClient } from 'pushduck/client';
import type { AppRouter } from '@/lib/upload';

export const client = createUploadClient<AppRouter>({
  endpoint: '/api/upload',
});
```

Each route is a hook, so call it inside a component:

```typescript
const { uploadFiles } = client.imageUpload({
  onProgress: (progress) => console.log(`${progress}%`),
});

// The second argument is metadata for your server middleware
await uploadFiles(files, { albumId: 'vacation-2025' });
```

To send auth headers, pass a `fetcher`:

```typescript
import { createUploadClient } from 'pushduck/client';
import type { AppRouter } from '@/lib/upload';

export const client = createUploadClient<AppRouter>({
  endpoint: '/api/upload',
  fetcher: (input, init) =>
    fetch(input, {
      ...init,
      headers: { ...init?.headers, Authorization: `Bearer ${getAuthToken()}` },
    }),
});
```

## Examples

### Multi-Route Upload Form

```typescript
function MultiUploadForm() {
  const imageUpload = useUpload<AppRouter>('imageUpload', { endpoint: '/api/upload' });
  const documentUpload = useUpload<AppRouter>('documentUpload', { endpoint: '/api/upload' });

  return (
    <div>
      <div>
        <h3>Images</h3>
        <input
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => imageUpload.uploadFiles(Array.from(e.target.files || []))}
        />
        {/* Render image upload state */}
      </div>

      <div>
        <h3>Documents</h3>
        <input
          type="file"
          accept=".pdf,.doc,.docx"
          multiple
          onChange={(e) => documentUpload.uploadFiles(Array.from(e.target.files || []))}
        />
        {/* Render document upload state */}
      </div>
    </div>
  );
}
```

### Custom Upload Component

```typescript
function CustomUploader() {
  const { uploadFiles, files, isUploading } = useUpload<AppRouter>('imageUpload', {
    endpoint: '/api/upload',
  });
  const [dragActive, setDragActive] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const droppedFiles = Array.from(e.dataTransfer.files);
    uploadFiles(droppedFiles);
  };

  return (
    <div
      className={`border-2 border-dashed p-8 text-center ${
        dragActive ? 'border-blue-500 bg-blue-50' : 'border-gray-300'
      }`}
      onDragOver={(e) => e.preventDefault()}
      onDragEnter={() => setDragActive(true)}
      onDragLeave={() => setDragActive(false)}
      onDrop={handleDrop}
    >
      {isUploading ? (
        <p>Uploading...</p>
      ) : (
        <p>Drag and drop files here</p>
      )}
    </div>
  );
}
```

## Environment Variables

```bash
# AWS S3
AWS_ACCESS_KEY_ID=your_access_key
AWS_SECRET_ACCESS_KEY=your_secret_key
AWS_REGION=us-east-1
AWS_BUCKET_NAME=your_bucket

# Cloudflare R2
CLOUDFLARE_ACCOUNT_ID=your_account_id
CLOUDFLARE_R2_ACCESS_KEY_ID=your_access_key
CLOUDFLARE_R2_SECRET_ACCESS_KEY=your_secret_key
R2_BUCKET=your_bucket

# DigitalOcean Spaces
DO_SPACES_ACCESS_KEY_ID=your_access_key
DO_SPACES_SECRET_ACCESS_KEY=your_secret_key

# MinIO
MINIO_ACCESS_KEY_ID=your_access_key
MINIO_SECRET_ACCESS_KEY=your_secret_key

# Neon Object Storage (written by `neon env pull`)
AWS_ENDPOINT_URL_S3=https://br-....storage.c-6.us-east-2.aws.neon.tech
AWS_ACCESS_KEY_ID=nak_live_...
AWS_SECRET_ACCESS_KEY=nsk_live_...
NEON_STORAGE_BUCKET=your_bucket
```

## Migration Guide

If you're upgrading from an older version, see our [Migration Guide](https://pushduck.org/docs/guides/migrate-to-enhanced-client) for step-by-step instructions.

## Contributing

We welcome contributions! Please see our [Contributing Guide](CONTRIBUTING.md) for details.

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Support

- **Documentation**: [pushduck.org](https://pushduck.org)
- **Issues**: [GitHub Issues](https://github.com/abhay-ramesh/pushduck/issues)
- **Discussions**: [GitHub Discussions](https://github.com/abhay-ramesh/pushduck/discussions)
