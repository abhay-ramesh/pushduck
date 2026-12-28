/**
 * React Hooks for pushduck
 *
 * This directory contains all client-side React hooks for file uploading.
 * All hooks are marked with "use client" and are safe for browser environments.
 */

// Main upload hook with enhanced type safety
export {
  formatETA,
  formatUploadSpeed,
  useUploadRoute,
} from "./use-upload-route";

// Type exports for hooks
export type {
  FileMetadata,
  UploadRouteConfig,
  UploadResult,
  UploadedFile,
} from "../types";
