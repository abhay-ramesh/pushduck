/**
 * A route: what may be uploaded, by whom, where it goes, and what happens then.
 *
 * `upload.file()` and `upload.image()` return one. Every method returns a new
 * route and leaves the one it was called on alone, so the methods can be
 * called in any order and a shared base route is safe to build on:
 *
 * ```ts
 * const signedIn = upload.file().middleware(requireUser);
 *
 * upload.createRouter({
 *   avatar: signedIn.accept("image/*").maxSize("2MB"),
 *   resume: signedIn.accept(".pdf").onComplete(saveResume),
 * });
 * ```
 */

import type { UploadConfig } from "../config/upload-config";
import { UploadError } from "../errors";
import type { FileInfo } from "../storage/client";
import {
  checkFile,
  declaredFile,
  withConstraints,
  type FileConstraints,
  type FileRules,
  type MimeType,
  type Rejection,
} from "./file-rules";

// ========================================
// Core Router Types
// ========================================

/**
 * Base context object for S3 route operations.
 * Contains the request object and optional metadata.
 *
 * @interface S3RouteContext
 */
export interface S3RouteContext {
  /** The incoming HTTP request */
  req: Request;
  /** Optional metadata from middleware or other sources */
  metadata?: Record<string, any>;
}

/**
 * File metadata structure used throughout the upload process.
 * Contains essential information about the file being uploaded.
 *
 * @interface S3FileMetadata
 *
 * @example
 * ```typescript
 * const fileMetadata: S3FileMetadata = {
 *   name: 'document.pdf',
 *   size: 1048576, // 1MB in bytes
 *   type: 'application/pdf',
 * };
 * ```
 */
export interface S3FileMetadata {
  /** Original filename */
  name: string;
  /** File size in bytes */
  size: number;
  /** MIME type of the file */
  type: string;
}

/**
 * Extended context for middleware functions.
 * Includes file metadata along with request context.
 *
 * @interface S3MiddlewareContext
 * @extends S3RouteContext
 */
export interface S3MiddlewareContext extends S3RouteContext {
  /** Metadata about the file being processed */
  file: S3FileMetadata;
  /**
   * Which request of the upload this is. Middleware runs on every one of them,
   * always over the same `file` and the same client `metadata` presign
   * received, so it can authorise each request the same way. Work that must
   * happen once — reserving quota, writing an audit row — belongs in
   * `"presign"`; checks that must hold until the end (the caller is still
   * signed in, still a member) belong in all of them.
   */
  phase: UploadPhase;
}

/**
 * The request of an upload that middleware is running for.
 *
 * - `"presign"` — the upload is being authorised: a key is chosen and a
 *   presigned URL (or multipart session) issued. Middleware's return value
 *   becomes the upload's metadata here, and only here.
 * - `"upload"` — a multipart upload is signing, listing or aborting parts.
 * - `"complete"` — the upload is being finished and `onUploadComplete` is
 *   about to run with the metadata decided at presign.
 */
export type UploadPhase = "presign" | "upload" | "complete";

/**
 * Context object for lifecycle hooks.
 * Contains file information, metadata, and upload results.
 *
 * @template T - Type of the metadata object
 * @interface S3LifecycleContext
 *
 * @example
 * ```typescript
 * const lifecycleContext: S3LifecycleContext<{ userId: string }> = {
 *   file: { name: 'image.jpg', size: 500000, type: 'image/jpeg' },
 *   metadata: { userId: 'user123' },
 *   url: 'https://bucket.s3.amazonaws.com/path/to/image.jpg',
 *   key: 'path/to/image.jpg',
 * };
 * ```
 */
export interface S3LifecycleContext<T = any> {
  /**
   * Unique, stable id for this upload, the same on every retry of its
   * completion. Use it as an idempotency key when the hook writes a row:
   * a client may retry a completion whose response it never received.
   * Absent only for uploads presigned before 0.8.
   */
  uploadId?: string;
  /**
   * The file as stored: `size` and `type` are what the provider reports, not
   * what the client declared. `name` is the client's original filename.
   */
  file: S3FileMetadata;
  /**
   * The stored object, as the provider reports it. Use `size` for billing
   * and quotas — never a client-declared size.
   */
  object?: FileInfo;
  /**
   * The metadata your middleware returned at presign — never the client's
   * claims, whatever the completion request contains.
   */
  metadata: T;
  /**
   * Permanent storage path (e.g. 'uploads/user123/photo.jpg').
   * Store this in your database — it never expires.
   */
  storagePath?: string;
  /**
   * Public URL of the uploaded file. Never expires if bucket has public access.
   * Store this in your database.
   */
  publicUrl?: string;
  /**
   * Temporary presigned download URL — expires in ~1 hour.
   * Use for immediate display only. Do NOT store in your database.
   */
  presignedUrl?: string;
  /** @deprecated Use `storagePath` instead. */
  key?: string;
  /** @deprecated Use `publicUrl` or `presignedUrl` instead. */
  url?: string;
}

/**
 * Middleware function type for processing requests.
 * Middleware can authenticate, validate, or transform request data.
 *
 * @template TInput - Input metadata type
 * @template TOutput - Output metadata type
 *
 * @example Authentication Middleware
 * ```typescript
 * const authMiddleware: S3Middleware<{}, { userId: string }> = async ({ req }) => {
 *   const token = req.headers.get('authorization');
 *   const user = await verifyToken(token);
 *   return { userId: user.id };
 * };
 * ```
 */
export type S3Middleware<TInput = any, TOutput = any> = (
  ctx: S3MiddlewareContext & { metadata: TInput },
) => Promise<TOutput> | TOutput;

/**
 * Lifecycle hook function type for upload events.
 * Hooks are called at specific points in the upload process.
 *
 * @template T - Metadata type
 *
 * @example Upload Complete Hook
 * ```typescript
 * const onComplete: S3LifecycleHook<{ userId: string }> = async ({ file, url, metadata }) => {
 *   await logUpload(file.name, url, metadata.userId);
 * };
 * ```
 */
export type S3LifecycleHook<T = any> = (
  ctx: S3LifecycleContext<T>,
) => Promise<void> | void;

/** An `onComplete` hook. The object is stored by now, so its path is known. */
export type S3CompleteHook<T = any> = (
  ctx: S3LifecycleContext<T> & { storagePath: string },
) => Promise<void> | void;

// ========================================
// Object Key Configuration Types
// ========================================

/**
 * What a route's `prefix`, `name` and `generateKey` functions receive.
 *
 * `metadata` is the output of the route's middleware chain, typed as such, so
 * a key built from it needs no cast.
 *
 * @template TMetadata - The middleware output type
 */
export interface PathContext<TMetadata = any> {
  /** The file as the client declared it. */
  file: { name: string; type: string };
  /** Metadata from middleware */
  metadata: TMetadata;
  /** The global `.paths()` configuration from `createUploadConfig()`. */
  globalConfig: NonNullable<UploadConfig["paths"]>;
  /** Name of the route being processed */
  routeName: string;
}

/**
 * The folder a route's keys live under: a fixed string, or computed per file.
 *
 * Nested under the global prefix. A fixed string may end in `/`; a computed
 * one must not produce an empty segment: `users/${id}` with an empty `id` is
 * refused rather than collapsed to `users`, which would drop the scope.
 */
export type PathPrefix<TMetadata = any> =
  string | ((ctx: PathContext<TMetadata>) => string);

/**
 * The last part of a key.
 *
 * - `"unique"` (default): the sanitised filename with a random 10-character id
 *   before the extension, `Q3 report.pdf` → `Q3_report-k3x9m2a7qp.pdf`. Never
 *   overwrites.
 * - `"original"`: the sanitised filename, `Q3_report.pdf`. Two uploads of the
 *   same name under the same prefix write the same object.
 * - a function: any relative path; it may contain `/`.
 */
export type PathName<TMetadata = any> =
  "original" | "unique" | ((ctx: PathContext<TMetadata>) => string);

/**
 * How a route names its objects.
 *
 * A key is `{global prefix}/{prefix}/{name}`, and every key passes through the
 * same chokepoint, which refuses traversal and re-sanitises each segment.
 *
 * @example
 * ```typescript
 * .paths({
 *   prefix: ({ metadata }) => `users/${metadata.userId}`,
 *   name: 'unique',
 * })
 * // → users/42/avatar-k3x9m2a7qp.png
 * ```
 */
export interface S3RoutePathConfig<TMetadata = any> {
  /** Folder for this route's keys, nested under the global prefix. */
  prefix?: PathPrefix<TMetadata>;
  /** The last part of the key. @default "unique" */
  name?: PathName<TMetadata>;
  /**
   * Escape hatch: returns the **whole** key, ignoring `prefix`, `name` and the
   * global prefix. Still passes through the key chokepoint. Prefer `prefix`
   * and `name`.
   */
  generateKey?: (ctx: PathContext<TMetadata>) => string;
}

// ========================================
// Route
// ========================================

/** A hook's context, with the error that caused it. */
export type S3ErrorHook<T = any> = (
  ctx: S3LifecycleContext<T> & { error: Error },
) => Promise<void> | void;

/** A custom check added with `.refine()`. */
interface Refinement {
  test: (ctx: { file: S3FileMetadata }) => boolean | Promise<boolean>;
  message: string;
}

/** Everything a route is, as data. */
export interface RouteDefinition<TMetadata = any> {
  readonly rules: FileRules;
  readonly refinements: readonly Refinement[];
  readonly middleware: readonly S3Middleware[];
  readonly paths?: S3RoutePathConfig<TMetadata>;
  /** Lifetime of upload URLs, in seconds. */
  readonly expiresIn?: number;
  /** Lifetime of the download URL returned on completion, in seconds. */
  readonly downloadExpiresIn?: number;
  readonly requireCompletionToken: boolean;
  readonly onStart?: S3LifecycleHook<TMetadata>;
  readonly onComplete?: S3CompleteHook<TMetadata>;
  readonly onError?: S3ErrorHook<TMetadata>;
}

/**
 * One upload route. Create it with `upload.file()` or `upload.image()`.
 *
 * @template TMetadata - What the route's middleware returns
 */
export class UploadRoute<TMetadata = any> {
  /**
   * Untyped on purpose: a route whose middleware always throws has metadata of
   * type `never`, and must still fit wherever any route does.
   *
   * @internal
   */
  readonly _definition: RouteDefinition;

  /** @internal Use `upload.file()` or `upload.image()`. */
  constructor(definition: Partial<RouteDefinition<TMetadata>> = {}) {
    this._definition = {
      rules: {},
      refinements: [],
      middleware: [],
      requireCompletionToken: true,
      ...definition,
    };
  }

  private with(
    change: Partial<RouteDefinition<TMetadata>>,
  ): UploadRoute<TMetadata> {
    return new UploadRoute({ ...this._definition, ...change });
  }

  private limit(constraints: FileConstraints): UploadRoute<TMetadata> {
    return this.with({
      rules: withConstraints(this._definition.rules, constraints),
    });
  }

  // ---- What may be uploaded ----

  /** Refuses files larger than this: `'5MB'`, or a number of bytes. */
  maxSize(size: string | number): UploadRoute<TMetadata> {
    return this.limit({ maxSize: size });
  }

  /** Refuses files smaller than this: `'1KB'`, or a number of bytes. */
  minSize(size: string | number): UploadRoute<TMetadata> {
    return this.limit({ minSize: size });
  }

  /** Refuses an upload of more files than this, as a whole. */
  maxFiles(count: number): UploadRoute<TMetadata> {
    return this.limit({ maxFiles: count });
  }

  /**
   * Accepts only these files, read like HTML `<input accept>`: MIME types,
   * wildcards and extensions. A file matching any entry passes. Replaces an
   * earlier list, including the `image/*` of `upload.image()`.
   *
   * @example
   * ```typescript
   * upload.file().accept(["image/*", ".pdf"]);
   * ```
   */
  accept(types: MimeType | readonly MimeType[]): UploadRoute<TMetadata> {
    return this.limit({ accept: types });
  }

  /**
   * Adds a check of your own. Returning false refuses the file with `message`.
   *
   * `file` is what the client declared: name, size and type. The bytes go
   * straight to storage and are never seen here, so inspect contents in
   * `.onComplete()`.
   *
   * @example
   * ```typescript
   * upload.file().refine(
   *   ({ file }) => file.name.length <= 100,
   *   "File names can be at most 100 characters",
   * );
   * ```
   */
  refine(
    test: (ctx: { file: S3FileMetadata }) => boolean | Promise<boolean>,
    message: string,
  ): UploadRoute<TMetadata> {
    return this.with({
      refinements: [...this._definition.refinements, { test, message }],
    });
  }

  /** Checks a file against this route's own limits, outside a request. */
  async validate(
    file: S3FileMetadata,
  ): Promise<{ success: boolean; error?: Rejection }> {
    const error = await rejectionOf(this._definition, file);
    return error ? { success: false, error } : { success: true };
  }

  // ---- By whom, and where it goes ----

  /**
   * Runs before anything is signed. Throw to refuse the upload; what it
   * returns becomes the upload's `metadata`, typed, everywhere after it.
   *
   * Several run in order, each receiving the previous one's result. The first
   * receives what the client sent, which is untrusted.
   *
   * @example
   * ```typescript
   * upload.image().middleware(async ({ req }) => {
   *   const user = await getUser(req);
   *   if (!user) throw new UploadError("UNAUTHORIZED", "Sign in to upload");
   *   return { userId: user.id };
   * });
   * ```
   */
  middleware<TNewMetadata>(
    middleware: S3Middleware<TMetadata, TNewMetadata>,
  ): UploadRoute<TNewMetadata> {
    return new UploadRoute<TNewMetadata>({
      ...this._definition,
      middleware: [...this._definition.middleware, middleware],
    });
  }

  /**
   * Names this route's objects: `{global prefix}/{prefix}/{name}`.
   *
   * After `.middleware()`, the functions receive its result as `metadata`.
   *
   * @example
   * ```typescript
   * upload
   *   .image()
   *   .middleware(async ({ req }) => ({ userId: await getUserId(req) }))
   *   .paths({
   *     prefix: ({ metadata }) => `users/${metadata.userId}`,
   *     name: "unique",
   *   });
   * // → users/42/avatar-k3x9m2a7qp.png
   * ```
   */
  paths(paths: S3RoutePathConfig<TMetadata>): UploadRoute<TMetadata> {
    return this.with({ paths: { ...this._definition.paths, ...paths } });
  }

  /**
   * How long signed URLs last, from 1 second to 7 days. Both default to 1 hour.
   *
   * A number sets the upload URL only. Pass an object to set the download URL
   * returned on completion too. Store the object's `storagePath`, not that
   * URL, and sign a new one with `storage.download.presignedUrl()` when needed.
   *
   * @example
   * ```typescript
   * upload.file().expiresIn(300);
   * upload.file().expiresIn({ upload: 300, download: 86400 });
   * ```
   */
  expiresIn(
    seconds: number | { upload?: number; download?: number },
  ): UploadRoute<TMetadata> {
    if (typeof seconds === "number") {
      return this.with({ expiresIn: expirySeconds("expiresIn", seconds) });
    }
    const { upload, download } = seconds;
    return this.with({
      ...(upload !== undefined && {
        expiresIn: expirySeconds("expiresIn.upload", upload),
      }),
      ...(download !== undefined && {
        downloadExpiresIn: expirySeconds("expiresIn.download", download),
      }),
    });
  }

  /**
   * Whether a completion must present the token issued at presign.
   *
   * **On by default.** A completion names its own key, so without the token
   * anyone who can reach the endpoint can claim that any object was uploaded
   * and fire `onComplete` for it.
   *
   * Pass `false` only while you still serve clients older than 0.7.0. They can
   * then complete, but get no presigned download URL.
   */
  requireCompletionToken(required = true): UploadRoute<TMetadata> {
    return this.with({ requireCompletionToken: required });
  }

  // ---- What happens then ----

  /** Runs once a file is accepted, before its upload URL is signed. */
  onStart(hook: S3LifecycleHook<TMetadata>): UploadRoute<TMetadata> {
    return this.with({ onStart: hook });
  }

  /**
   * Runs once the object is in storage and has been checked against the
   * route's limits. A client may retry a completion, so use `uploadId` as the
   * idempotency key when writing a row.
   *
   * @example
   * ```typescript
   * upload.image().onComplete(async ({ uploadId, file, storagePath }) => {
   *   await db.files.upsert({ id: uploadId, name: file.name, storagePath });
   * });
   * ```
   */
  onComplete(hook: S3CompleteHook<TMetadata>): UploadRoute<TMetadata> {
    return this.with({ onComplete: hook });
  }

  /** Runs when a file is refused or its completion fails. */
  onError(hook: S3ErrorHook<TMetadata>): UploadRoute<TMetadata> {
    return this.with({ onError: hook });
  }

  // ---- Old names ----

  /**
   * @deprecated Never called: bytes go from the browser to storage, so the
   * server has no progress to report. Use the client's `onProgress`.
   */
  onProgress(
    _hook: (
      ctx: S3LifecycleContext<TMetadata> & { progress: number },
    ) => Promise<void> | void,
  ): UploadRoute<TMetadata> {
    console.warn(
      "⚠️ pushduck: a route's .onProgress() is never called, because files go straight from the browser to storage. Use the client's onProgress instead.",
    );
    return this;
  }

  /** @deprecated See `.onProgress()`. */
  onUploadProgress(
    hook: (
      ctx: S3LifecycleContext<TMetadata> & { progress: number },
    ) => Promise<void> | void,
  ): UploadRoute<TMetadata> {
    return this.onProgress(hook);
  }

  /** @deprecated Use `.onStart()`. */
  onUploadStart(hook: S3LifecycleHook<TMetadata>): UploadRoute<TMetadata> {
    warnRenamed("onUploadStart", "onStart");
    return this.onStart(hook);
  }

  /** @deprecated Use `.onComplete()`. */
  onUploadComplete(hook: S3CompleteHook<TMetadata>): UploadRoute<TMetadata> {
    warnRenamed("onUploadComplete", "onComplete");
    return this.onComplete(hook);
  }

  /** @deprecated Use `.onError()`. */
  onUploadError(hook: S3ErrorHook<TMetadata>): UploadRoute<TMetadata> {
    warnRenamed("onUploadError", "onError");
    return this.onError(hook);
  }

  /** @deprecated Use `.maxSize()`. */
  maxFileSize(size: string | number): UploadRoute<TMetadata> {
    warnRenamed("maxFileSize", "maxSize");
    return this.maxSize(size);
  }

  /** @deprecated Use `.maxSize()`. */
  max(size: string | number): UploadRoute<TMetadata> {
    warnRenamed("max", "maxSize");
    return this.maxSize(size);
  }

  /** @deprecated Use `.minSize()`. */
  min(size: string | number): UploadRoute<TMetadata> {
    warnRenamed("min", "minSize");
    return this.minSize(size);
  }

  /** @deprecated Use `.accept()`. */
  types(types: readonly string[]): UploadRoute<TMetadata> {
    warnRenamed("types", "accept");
    return this.accept(types);
  }

  /** @deprecated Use `.accept()` with dot-prefixed extensions: `[".pdf"]`. */
  extensions(extensions: readonly string[]): UploadRoute<TMetadata> {
    warnRenamed("extensions", "accept");
    return this.accept(
      extensions.map((extension) => `.${extension.replace(/^\./, "")}`),
    );
  }

  /** @deprecated Use `.accept()` with MIME types: `["image/png"]`. */
  formats(formats: readonly string[]): UploadRoute<TMetadata> {
    warnRenamed("formats", "accept");
    const subtypes: Record<string, string> = { jpg: "jpeg", svg: "svg+xml" };
    return this.accept(
      formats.map((format) => {
        const name = format.toLowerCase();
        return `image/${subtypes[name] ?? name}`;
      }),
    );
  }
}

/** A route for any file. */
export function fileRoute(constraints: FileConstraints = {}): UploadRoute {
  return new UploadRoute({ rules: withConstraints({}, constraints) });
}

/** A route for images: `accept: "image/*"`, unless given another list. */
export function imageRoute(constraints: FileConstraints = {}): UploadRoute {
  return new UploadRoute({
    rules: withConstraints({ types: ["image/*"] }, constraints),
  });
}

/** Why a route refuses this file, or null when it doesn't. */
export async function rejectionOf(
  { rules, refinements }: Pick<RouteDefinition, "rules" | "refinements">,
  sent: S3FileMetadata,
): Promise<Rejection | null> {
  // Lower case, as the rules are and as `File.type` always is. A check such as
  // `file.type !== "image/svg+xml"` must not be passed by "image/SVG+XML".
  const { name, type } = declaredFile(sent);
  const file = { name, size: sent.size, type: type.toLowerCase() };

  const broken = checkFile(rules, file);
  if (broken) return broken;

  for (const { test, message } of refinements) {
    try {
      if (!(await test({ file })))
        return { code: "VALIDATION_FAILED", message };
    } catch (error) {
      return {
        code: "VALIDATION_FAILED",
        message: error instanceof Error ? error.message : message,
      };
    }
  }
  return null;
}

const MAX_EXPIRY_SECONDS = 604800;

function expirySeconds(label: string, value: number): number {
  if (Number.isFinite(value) && value > 0 && value <= MAX_EXPIRY_SECONDS) {
    return value;
  }
  throw new UploadError(
    "CONFIG_INVALID",
    `${label} must be between 1 and ${MAX_EXPIRY_SECONDS} seconds (7 days), got ${value}`,
    { meta: { label, value } },
  );
}

function warnRenamed(from: string, to: string): void {
  console.warn(`⚠️ pushduck: .${from}() is deprecated. Use .${to}() instead.`);
}
