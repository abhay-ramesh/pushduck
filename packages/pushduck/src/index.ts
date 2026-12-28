/**
 * pushduck - Client-side exports
 *
 * This file provides all client-side functionality for React components and hooks.
 * Import server-side functionality from 'pushduck/server'
 */

// ========================================
// HOOKS
// ========================================

// Preferred upload hook — hooks should look like hooks
export { useUpload } from "./hooks/use-upload-route";
// Legacy name kept for backward compatibility
export { useUploadRoute } from "./hooks";

// ========================================
// UTILITY FUNCTIONS
// ========================================

// File size and time formatting utilities
export { formatETA, formatUploadSpeed } from "./hooks/use-upload-route";

// ========================================
// TYPES & INTERFACES
// ========================================

// Upload result types
export type {
  FileMetadata,
  UploadRouteConfig,
  UploadResult,
  UploadedFile,
} from "./types";

// Client configuration types
export type { ClientConfig } from "./types";

// Router types for type inference
export type {
  InferClientRouter,
  RouteNames,
  UploadRouter,
  TypedRouteHook,
} from "./types";

// ========================================
// CONFIGURATION (Client-safe)
// ========================================

// Provider configurations (for setup reference)
export { createProvider } from "./core/providers";

// Upload configuration utilities
export { createUploadConfig } from "./core/config/upload-config";

// Every type `createUploadConfig()` hands back, so a consumer emitting
// declarations can name what it exports (see declaration-consumer.test.ts).
export type {
  UploadBuilder,
  UploadConfig,
  UploadConfigBuilder,
  UploadInitResult,
} from "./core/config/upload-config";
export type { ProviderConfig, ProviderType } from "./core/providers";
export type { FileConstraints } from "./core/router/file-rules";
export type { UploadRoute } from "./core/router/route";
export type { StorageInstance } from "./core/storage/storage-api";

// Old names, all deprecated.
export type {
  RouterRouteNames,
  S3FileMetadata,
  S3RouteUploadConfig,
  S3RouteUploadResult,
  S3Router,
  S3UploadedFile,
} from "./legacy-names";
