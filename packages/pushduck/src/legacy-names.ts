/**
 * The names these types had when S3 was the only provider.
 *
 * Each is an alias of the type to use, so code written with them still
 * compiles, and errors name the type to import. Nothing in here is used by
 * the library: every type has one name, the one it is declared with.
 */

import type { FileConstraints } from "./core/router/file-rules";
import type {
  CompleteHook,
  LifecycleContext,
  LifecycleHook,
  Middleware,
  MiddlewareContext,
  RouteContext,
  RoutePathConfig,
} from "./core/router/route";
import type { RouterDefinition } from "./core/router/router-v2";
import type {
  FileMetadata,
  RouteNames,
  UploadedFile,
  UploadResult,
  UploadRouteConfig,
  UploadRouter,
} from "./types";

/** @deprecated Use `UploadedFile`. */
export type S3UploadedFile = UploadedFile;
/** @deprecated Use `FileMetadata`. */
export type S3FileMetadata = FileMetadata;
/** @deprecated Use `UploadResult`. */
export type S3RouteUploadResult = UploadResult;
/** @deprecated Use `UploadRouteConfig`. */
export type S3RouteUploadConfig = UploadRouteConfig;
/** @deprecated Use `UploadRouter`. */
export type S3Router<TRoutes extends RouterDefinition = Record<string, any>> =
  UploadRouter<TRoutes>;
/** @deprecated Use `RouteNames`. */
export type RouterRouteNames<T> = RouteNames<T>;

/** @deprecated Use `RouterDefinition`. */
export type S3RouterDefinition = RouterDefinition;
/** @deprecated Use `FileConstraints`. */
export type S3FileConstraints = FileConstraints;
/** @deprecated Use `RouteContext`. */
export type S3RouteContext = RouteContext;
/** @deprecated Use `MiddlewareContext`. */
export type S3MiddlewareContext = MiddlewareContext;
/** @deprecated Use `Middleware`. */
export type S3Middleware<TInput = any, TOutput = any> = Middleware<
  TInput,
  TOutput
>;
/** @deprecated Use `LifecycleContext`. */
export type S3LifecycleContext<T = any> = LifecycleContext<T>;
/** @deprecated Use `LifecycleHook`. */
export type S3LifecycleHook<T = any> = LifecycleHook<T>;
/** @deprecated Use `CompleteHook`. */
export type S3CompleteHook<T = any> = CompleteHook<T>;
/** @deprecated Use `RoutePathConfig`. */
export type S3RoutePathConfig<TMetadata = any> = RoutePathConfig<TMetadata>;
