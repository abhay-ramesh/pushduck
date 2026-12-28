/**
 * Everything the server needs: configure storage, declare upload routes, and
 * work with stored files.
 *
 * ```ts
 * import { createUploadConfig } from "pushduck/server";
 *
 * const { upload, storage } = createUploadConfig()
 *   .provider("aws", { bucket, region, accessKeyId, secretAccessKey })
 *   .build();
 *
 * const router = upload.createRouter({
 *   avatar: upload
 *     .image()
 *     .maxSize("2MB")
 *     .middleware(async ({ req }) => ({ userId: await getUserId(req) }))
 *     .paths({ prefix: ({ metadata }) => `users/${metadata.userId}` }),
 * });
 *
 * export const { GET, POST } = router.handlers;
 * export type AppRouter = typeof router;
 * ```
 *
 * Browser code imports from `pushduck/client`. Framework adapters are in
 * `pushduck/adapters`; anything that speaks Web-standard `Request` and
 * `Response` needs none.
 */

// ---- Configuration ----

export { createUploadConfig } from "./core/config/upload-config";
export type {
  UploadBuilder,
  UploadConfig,
  UploadConfigBuilder,
  UploadInitResult,
} from "./core/config/upload-config";

export {
  createProvider,
  getProviderEndpoint,
  validateProviderConfig,
} from "./core/providers";
export type {
  AWSProviderConfig,
  BaseProviderConfig,
  CloudflareR2Config,
  DigitalOceanSpacesConfig,
  GoogleCloudStorageConfig,
  MinIOConfig,
  NeonStorageConfig,
  ProviderConfig,
  ProviderConfigMap,
  ProviderType,
  R2Jurisdiction,
  S3AclValue,
  S3CompatibleConfig,
} from "./core/providers";

// ---- Routes ----

export { UploadRoute } from "./core/router/route";
export type {
  PathContext,
  PathName,
  PathPrefix,
  ErrorHook,
  CompleteHook,
  LifecycleContext,
  LifecycleHook,
  Middleware,
  MiddlewareContext,
  RouteContext,
  RoutePathConfig,
  UploadPhase,
} from "./core/router/route";
export type {
  FileConstraints,
  FileRules,
  MimeType,
} from "./core/router/file-rules";

export { createS3RouterWithConfig } from "./core/router/router-v2";
export type {
  GetRoute,
  InferRouteMetadata,
  InferRouterRoutes,
  RouterDefinition,
} from "./core/router/router-v2";
export type {
  RouteNames,
  UploadRouter,
  UploadedFile,
  UploadResult,
} from "./types";

// ---- Errors ----

/**
 * Throw `UploadError` from `.middleware()` so the client gets the right HTTP
 * status and a code it can branch on.
 */
export {
  isRequestScoped,
  isUploadError,
  toProblemDetails,
  toUploadError,
  UPLOAD_ERROR_CODES,
  UploadError,
} from "./core/errors";
export type {
  ProblemDetails,
  UploadErrorCode,
  UploadErrorOptions,
} from "./core/errors";

/** What storage operations throw. */
export {
  createConfigError,
  createFileError,
  createNetworkError,
  createS3Error,
  isConfigError,
  isFileError,
  isPushduckError,
  isS3Error,
  PushduckError,
  wrapAsync,
} from "./core/types/errors";
export type {
  PushduckErrorCode,
  PushduckErrorContext,
  PushduckResult,
} from "./core/types/errors";

// ---- Stored files ----

export { createStorage, StorageInstance } from "./core/storage/storage-api";
export { createS3Client, resetS3Client } from "./core/storage/client";
export type {
  ContentDispositionType,
  CopyFileOptions,
  DeleteByPrefixResult,
  DeleteError,
  DeleteFilesResult,
  DownloadResponseOptions,
  FileInfo,
  FileInfoResult,
  ListedFile,
  FileKeyOptions,
  FileValidationResult,
  ListFilesOptions,
  ListFilesResult,
  PaginatedListOptions,
  PresignedDownloadOptions,
  PresignedUrlOptions,
  PresignedUrlResult,
  ProgressCallback,
  StoredObject,
  UploadFileOptions,
  UploadProgress,
  ValidationRules,
} from "./core/storage";

// ---- Operations ----

export {
  endOperation,
  metrics,
  recordOperation,
  startOperation,
  trackOperation,
} from "./core/utils/metrics";
export type { AggregatedMetrics, OperationMetrics } from "./core/utils/metrics";

export {
  getHealthReport,
  healthChecker,
  runHealthCheck,
} from "./core/utils/health-check";
export type { HealthCheck, HealthCheckResult } from "./core/utils/health-check";

export { logger } from "./core/utils/logger";
export type { LogLevel } from "./core/utils/logger";

// Old names, all deprecated.
export type {
  S3CompleteHook,
  S3FileConstraints,
  S3LifecycleContext,
  S3LifecycleHook,
  S3Middleware,
  S3MiddlewareContext,
  S3RouteContext,
  S3RoutePathConfig,
  S3Router,
  S3RouterDefinition,
} from "./legacy-names";
