/**
 * @fileoverview pushduck - Client-side exports
 *
 * This module provides all client-side functionality for React components and hooks.
 * It serves as the main entry point for client-side pushduck usage, offering:
 *
 * - **Upload Client**: Type-safe client with property-based access
 * - **React Hooks**: Hooks for file uploads with progress tracking
 * - **Client Metadata**: Pass contextual data from UI to server
 * - **Utility Functions**: File formatting and helper utilities
 * - **Type Definitions**: Comprehensive TypeScript types for client usage
 *
 * For server-side functionality (providers, schemas, routers), import from 'pushduck/server' instead.
 *
 * @example Basic Client Setup (Property-Based)
 * ```typescript
 * import { createUploadClient } from 'pushduck/client';
 * import type { AppRouter } from '@/lib/upload';
 *
 * // Create type-safe client
 * const upload = createUploadClient<AppRouter>({
 *   endpoint: '/api/upload'
 * });
 *
 * // Use in React component
 * function UploadComponent() {
 *   const { uploadFiles, files, isUploading } = upload.imageUpload();
 *
 *   return (
 *     <div>
 *       <input
 *         type="file"
 *         onChange={(e) => uploadFiles(Array.from(e.target.files || []))}
 *       />
 *       {isUploading && <div>Uploading...</div>}
 *     </div>
 *   );
 * }
 * ```
 *
 * @example Hook-Based Approach
 * ```typescript
 * import { useUploadRoute } from 'pushduck/client';
 * import type { AppRouter } from '@/lib/upload';
 *
 * function HookUpload() {
 *   const { uploadFiles, files, isUploading } = useUploadRoute<AppRouter>('imageUpload');
 *
 *   return (
 *     <div>
 *       <input
 *         type="file"
 *         multiple
 *         onChange={(e) => uploadFiles(Array.from(e.target.files || []))}
 *       />
 *     </div>
 *   );
 * }
 * ```
 *
 * @example With Client-Side Metadata
 * ```typescript
 * import { createUploadClient } from 'pushduck/client';
 * import { useState } from 'react';
 *
 * function MetadataUpload() {
 *   const [albumId, setAlbumId] = useState('vacation-2025');
 *   const { uploadFiles } = upload.imageUpload();
 *
 *   const handleUpload = (files: File[]) => {
 *     // Pass UI context as metadata
 *     uploadFiles(files, {
 *       albumId: albumId,
 *       tags: ['vacation', 'summer'],
 *       visibility: 'private'
 *     });
 *   };
 *
 *   return (
 *     <div>
 *       <select value={albumId} onChange={(e) => setAlbumId(e.target.value)}>
 *         <option value="vacation-2025">Vacation 2025</option>
 *         <option value="family">Family Photos</option>
 *       </select>
 *       <input type="file" multiple onChange={(e) => handleUpload(Array.from(e.target.files || []))} />
 *     </div>
 *   );
 * }
 * ```
 *
 * @example Advanced Upload with Progress
 * ```typescript
 * import { useUploadRoute, formatETA, formatUploadSpeed } from 'pushduck/client';
 *
 * function AdvancedUpload() {
 *   const {
 *     uploadFiles,
 *     files,
 *     isUploading,
 *     progress,
 *     uploadSpeed,
 *     eta,
 *     errors
 *   } = useUploadRoute<AppRouter>('documentUpload', {
 *     onProgress: (progress) => console.log(`Progress: ${progress}%`),
 *     onSuccess: (results) => console.log('Completed:', results),
 *     onError: (error) => console.error('Failed:', error),
 *   });
 *
 *   return (
 *     <div>
 *       {isUploading && (
 *         <div>
 *           <div>Progress: {progress}%</div>
 *           <div>Speed: {uploadSpeed ? formatUploadSpeed(uploadSpeed) : 'Calculating...'}</div>
 *           <div>ETA: {eta ? formatETA(eta) : 'Calculating...'}</div>
 *         </div>
 *       )}
 *       {errors.length > 0 && <div>Errors: {errors.join(', ')}</div>}
 *     </div>
 *   );
 * }
 * ```
 *
 */

// ========================================
// ENHANCED CLIENT
// ========================================

/**
 * Type-safe upload client with enhanced type inference.
 * Creates a client that knows about your router's routes and their types.
 *
 * @example Basic Client Creation
 * ```typescript
 * import { createUploadClient } from 'pushduck';
 * import type { AppRouter } from './api/upload/route';
 *
 * const client = createUploadClient<AppRouter>({
 *   url: '/api/upload',
 * });
 *
 * // Type-safe uploads
 * const result = await client.profileImage.upload({ file });
 * const results = await client.documents.upload({ files: [file1, file2] });
 * ```
 *
 * @example Client with Custom Configuration
 * ```typescript
 * const client = createUploadClient<AppRouter>({
 *   url: '/api/upload',
 *   headers: {
 *     'Authorization': `Bearer ${token}`,
 *   },
 *   timeout: 30000, // 30 seconds
 *   retries: 3,
 * });
 * ```
 */
export { createUploadClient } from "./client/upload-client";

/**
 * Promise-based upload functions, for use with an async-state library.
 *
 * `useUploadRoute` owns loading and error state itself. When TanStack Query,
 * tRPC, SWR, or Effect should own it instead, use these: they resolve with
 * results and reject on failure, which is the contract `useMutation` expects.
 *
 * @example TanStack Query / tRPC
 * ```typescript
 * const { mutate, isPending } = useMutation({
 *   mutationFn: (files: File[]) =>
 *     uploadFiles({ files, route: "imageUpload", endpoint: "/api/upload" }),
 *   onSuccess: () => utils.files.list.invalidate(),
 * });
 * ```
 */
export {
  uploadFile,
  uploadFiles,
  UploadBatchError,
} from "./core/upload/upload-files";
export type {
  UploadFileOptions,
  UploadFilesOptions,
  UploadFilesResult,
} from "./core/upload/upload-files";

// ========================================
// HOOKS
// ========================================

/**
 * Main React hook for file uploads with comprehensive state management.
 * Provides upload functionality, progress tracking, and error handling.
 *
 * @example Basic Hook Usage
 * ```typescript
 * import { useUploadRoute } from 'pushduck';
 *
 * function UploadComponent() {
 *   const { upload, isUploading, progress, error } = useUploadRoute({
 *     client,
 *     route: 'profileImage',
 *   });
 *
 *   const handleUpload = async (file: File) => {
 *     try {
 *       const result = await upload({ file });
 *       console.log('Uploaded to:', result.url);
 *     } catch (error) {
 *       console.error('Upload failed:', error);
 *     }
 *   };
 *
 *   return (
 *     <div>
 *       <input type="file" onChange={(e) => handleUpload(e.target.files[0])} />
 *       {isUploading && <div>Uploading... {progress}%</div>}
 *       {error && <div>Error: {error.message}</div>}
 *     </div>
 *   );
 * }
 * ```
 *
 * @example Hook with Lifecycle Callbacks
 * ```typescript
 * const { upload, isUploading, progress } = useUploadRoute({
 *   client,
 *   route: 'documents',
 *   onStart: () => console.log('Upload started'),
 *   onProgress: (progress) => console.log(`Progress: ${progress}%`),
 *   onComplete: (result) => console.log('Upload complete:', result),
 *   onError: (error) => console.error('Upload failed:', error),
 * });
 * ```
 */
// Preferred: hooks should look like hooks
export { useUpload } from "./hooks/use-upload-route";
// Legacy name kept for backward compatibility
export { useUploadRoute } from "./hooks";

// ========================================
// UTILITY FUNCTIONS
// ========================================

/**
 * Utility functions for formatting file upload information.
 * Provides human-readable formatting for upload speed and time estimates.
 *
 * @example Formatting Utilities
 * ```typescript
 * import { formatETA, formatUploadSpeed } from 'pushduck';
 *
 * const uploadSpeed = 1048576; // bytes per second
 * const eta = 30; // seconds
 *
 * console.log(`Speed: ${formatUploadSpeed(uploadSpeed)}`); // "Speed: 1.0 MB/s"
 * console.log(`ETA: ${formatETA(eta)}`); // "ETA: 30s"
 * ```
 *
 * @example In Upload Progress Display
 * ```typescript
 * function UploadProgress({ uploadSpeed, eta, progress }) {
 *   return (
 *     <div>
 *       <div>Progress: {progress}%</div>
 *       <div>Speed: {formatUploadSpeed(uploadSpeed)}</div>
 *       <div>Time remaining: {formatETA(eta)}</div>
 *     </div>
 *   );
 * }
 * ```
 */
export { formatETA, formatUploadSpeed } from "./hooks/use-upload-route";

// ========================================
// CLIENT-SAFE TYPES (EXISTING)
// ========================================

/**
 * Core client-side types for file metadata and upload results.
 * These types are safe to use in client-side code and don't contain server-specific information.
 *
 * @example Using File Metadata
 * ```typescript
 * import type { FileMetadata, UploadedFile } from 'pushduck';
 *
 * const fileMetadata: FileMetadata = {
 *   name: 'document.pdf',
 *   size: 1048576,
 *   type: 'application/pdf',
 * };
 *
 * const uploadedFile: UploadedFile = {
 *   ...fileMetadata,
 *   url: 'https://bucket.s3.amazonaws.com/uploads/document.pdf',
 *   key: 'uploads/document.pdf',
 * };
 * ```
 */
export type {
  FileMetadata,
  UploadRouteConfig,
  UploadResult,
  UploadedFile,
} from "./types";

// ========================================
// ENHANCED TYPES
// ========================================

/**
 * Enhanced type-safe client types with router inference.
 * Provides full TypeScript support for upload clients and hooks.
 *
 * @example Type-safe Client Usage
 * ```typescript
 * import type { InferClientRouter, TypedRouteHook } from 'pushduck';
 * import type { AppRouter } from './api/upload/route';
 *
 * // Infer client router type
 * type ClientRouter = InferClientRouter<AppRouter>;
 *
 * // Type-safe hook usage
 * const profileImageHook: TypedRouteHook<AppRouter, 'profileImage'> = useUploadRoute({
 *   client,
 *   route: 'profileImage',
 * });
 * ```
 *
 * @example Router Route Names
 * ```typescript
 * import type { RouteNames } from 'pushduck';
 * import type { AppRouter } from './api/upload/route';
 *
 * type Names = RouteNames<AppRouter>; // 'profileImage' | 'documents' | ...
 *
 * function UploadSelector({ route }: { route: RouteNames }) {
 *   const { upload } = useUploadRoute({ client, route });
 *   // ...
 * }
 * ```
 */
export type {
  ClientConfig,
  InferClientRouter,
  RouteUploadOptions,
  RouteNames,
  UploadRouter,
  TypedRouteHook,
  TypedUploadedFile,
  UploadAdvancedConfig,
} from "./types";

/**
 * The error type every pushduck failure uses.
 *
 * Built on HTTP status codes and RFC 9457 rather than any framework's error
 * convention — map `code`/`status` to your ecosystem's shape in your own code.
 */
export { isUploadError, UPLOAD_ERROR_CODES, UploadError } from "./core/errors";
export type { UploadErrorCode } from "./core/errors";

/**
 * Remembering an interrupted multipart upload, so it can resume.
 *
 * Resume is opt-in: without a store, an interrupted upload restarts from zero.
 * `createWebStore()` persists across page reloads via `localStorage` and
 * degrades to no-resume when storage is unavailable, which is the right
 * default for a browser. Pass your own `storage` to back it with something
 * else.
 *
 * @example
 * ```typescript
 * const { uploadFiles } = upload.videoUpload({
 *   multipart: { store: createWebStore() },
 * });
 * ```
 */
export {
  createMemoryStore,
  createWebStore,
} from "./core/upload/multipart/store";
export type {
  ResumableUpload,
  UploadStore,
} from "./core/upload/multipart/store";

/**
 * Reading a large file one part at a time instead of loading it whole.
 *
 * Rarely needed in a browser, where `Blob.slice` is already a free view into
 * bytes the browser holds. Exported here so a codebase shared with React
 * Native can import from one place — see the React Native entry point, where
 * this is what keeps a 500 MB video from being read into memory.
 */
export {
  createBlobChunkReader,
  createRangeChunkReader,
  decodeBase64,
} from "./core/upload/multipart/chunk-reader";
export type {
  ChunkBody,
  ChunkReader,
} from "./core/upload/multipart/chunk-reader";

// Old names, all deprecated.
export type {
  RouterRouteNames,
  S3FileMetadata,
  S3RouteUploadConfig,
  S3RouteUploadResult,
  S3Router,
  S3UploadedFile,
} from "./legacy-names";
