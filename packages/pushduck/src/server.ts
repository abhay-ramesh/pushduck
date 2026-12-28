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
  S3ErrorHook as ErrorHook,
  S3LifecycleContext as LifecycleContext,
  S3LifecycleHook as LifecycleHook,
  S3Middleware as Middleware,
  S3MiddlewareContext as MiddlewareContext,
  S3RouteContext as RouteContext,
  S3RoutePathConfig as RoutePathConfig,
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
  S3RouterDefinition as RouterDefinition,
} from "./core/router/router-v2";
export type {
  RouteNames,
  S3Router,
  UploadedFile,
  UploadResult,
  UploadRouter,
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

// ---- S3-prefixed names, from when S3 was the only provider ----

export type {
  /** @deprecated Use `FileConstraints`. */
  FileConstraints as S3FileConstraints,
} from "./core/router/file-rules";
export type {
  /** @deprecated Use `LifecycleContext`. */
  S3LifecycleContext,
  /** @deprecated Use `LifecycleHook`. */
  S3CompleteHook,
  S3LifecycleHook,
  /** @deprecated Use `Middleware`. */
  S3Middleware,
  /** @deprecated Use `MiddlewareContext`. */
  S3MiddlewareContext,
  /** @deprecated Use `RouteContext`. */
  S3RouteContext,
  /** @deprecated Use `RoutePathConfig`. */
  S3RoutePathConfig,
} from "./core/router/route";
export type {
  /** @deprecated Use `RouterDefinition`. */
  S3RouterDefinition,
} from "./core/router/router-v2";
