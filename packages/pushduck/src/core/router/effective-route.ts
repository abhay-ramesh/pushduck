/**
 * A route as the router runs it: its own settings, with the config's
 * `.defaults()`, `.hooks()` and `.security()` applied.
 *
 * Resolved once per route, here, so that presigning, multipart uploads and
 * completion cannot disagree about what a global setting means. They were
 * once stored on the config and read by nothing, which left a documented
 * `.defaults({ maxFileSize })` enforcing no limit at all.
 */

import type { UploadConfig } from "../config/upload-config";
import { UploadError, type UploadErrorCode } from "../errors";
import { S3FileSchema, type S3FileConstraints, type S3Schema } from "../schema";
import type { S3FileMetadata, S3LifecycleContext, S3Route } from "./router-v2";

type Hook<TExtra = unknown> = (
  ctx: S3LifecycleContext<any> & TExtra,
) => Promise<void> | void;

/** Why a file was refused: a code to branch on, a message to show. */
export interface Rejection {
  code: UploadErrorCode;
  message: string;
}

/** The schema's own codes, in the vocabulary the protocol speaks. */
const REJECTION_CODES: Record<string, UploadErrorCode> = {
  FILE_TOO_LARGE: "FILE_TOO_LARGE",
  INVALID_FILE_TYPE: "FILE_TYPE_NOT_ALLOWED",
  INVALID_FILE_EXTENSION: "FILE_TYPE_NOT_ALLOWED",
};

export interface EffectiveRoute {
  /** Refuses a batch larger than the route's `.maxFiles()`. */
  assertFileCount(count: number): void;
  /** Why this file is not acceptable here, or null when it is. */
  check(file: S3FileMetadata): Promise<Rejection | null>;
  /** The config's default metadata, under whatever middleware produced. */
  metadata(produced: unknown): unknown;
  onStart: Hook;
  onComplete: Hook;
  onError: Hook<{ error: Error }>;
}

export function effectiveRoute(
  route: S3Route<any, any>,
  config: UploadConfig,
): EffectiveRoute {
  const own = route._getConfig();
  const { hooks, defaults } = config;
  const fallback = defaultConstraints(own.schema, defaults);

  const maxFiles =
    own.schema instanceof S3FileSchema
      ? own.schema._getConstraints().maxFiles
      : undefined;

  return {
    assertFileCount(count) {
      if (maxFiles === undefined || count <= maxFiles) return;
      // About the batch, so it fails the request: no one file is at fault, and
      // signing the first few would leave the caller to guess which.
      throw new UploadError(
        "TOO_MANY_FILES",
        `${count} files in one upload; this route allows ${maxFiles}`,
        { meta: { limit: maxFiles, actual: count } },
      );
    },

    async check(file) {
      // Metadata only: constraints never read the bytes.
      const probe = new File([], file.name, { type: file.type });
      Object.defineProperty(probe, "size", { value: file.size });

      for (const schema of fallback ? [fallback, own.schema] : [own.schema]) {
        const result = await schema.validate(probe);
        if (!result.success)
          return {
            code:
              REJECTION_CODES[result.error?.code ?? ""] ?? "VALIDATION_FAILED",
            message: result.error?.message || "Validation failed",
          };
      }
      return null;
    },

    metadata: (produced) =>
      defaults?.metadata && isRecordOrNothing(produced)
        ? { ...defaults.metadata, ...produced }
        : produced,

    onStart: both(hooks?.onUploadStart, own.onStart ?? own.onUploadStart),
    onComplete: both(
      hooks?.onUploadComplete,
      own.onComplete ?? own.onUploadComplete,
    ),
    onError: both(hooks?.onUploadError, own.onError ?? own.onUploadError),
  };
}

/** Refuses routes that `security.requireAuth` says must not exist. */
export function assertAuthenticated(
  routes: Record<string, S3Route<any, any>>,
  config: UploadConfig,
): void {
  if (!config.security?.requireAuth) return;

  const open = Object.entries(routes)
    .filter(([, route]) => !route._getConfig().middleware?.length)
    .map(([name]) => name);
  if (open.length === 0) return;

  throw new UploadError(
    "CONFIG_INVALID",
    `security.requireAuth is set, but these routes have no middleware to ` +
      `authenticate anyone: ${open.join(", ")}. Add .middleware() to each.`,
  );
}

/**
 * Refuses a browser request from an origin the config doesn't list.
 *
 * Same-origin requests always pass, and so does a request with no `Origin`:
 * only browsers send one, and a script can claim any. This keeps other sites
 * from using a visitor's session; it does not authenticate the caller.
 */
export function assertAllowedOrigin(
  request: Request,
  config: UploadConfig,
): void {
  const allowed = config.security?.allowedOrigins;
  const origin = request.headers.get("origin");
  if (!allowed || !origin) return;

  const hosts = [
    new URL(request.url).host,
    request.headers.get("host"),
    request.headers.get("x-forwarded-host"),
  ];
  if (hosts.includes(origin.replace(/^https?:\/\//, ""))) return;
  if (allowed.some((pattern) => matchesOrigin(origin, pattern))) return;

  throw new UploadError("FORBIDDEN", "This origin is not allowed to upload", {
    meta: { origin },
  });
}

/** `*`, an exact origin, or one with a single `*` such as `https://*.app.com`. */
function matchesOrigin(origin: string, pattern: string): boolean {
  const star = pattern.indexOf("*");
  if (star === -1) return origin === pattern.replace(/\/$/, "");
  const start = pattern.slice(0, star);
  const end = pattern.slice(star + 1);
  return (
    origin.length >= start.length + end.length &&
    origin.startsWith(start) &&
    origin.endsWith(end)
  );
}

/** The config's limits this route leaves unset, or null when it sets them all. */
function defaultConstraints(
  schema: S3Schema,
  defaults: UploadConfig["defaults"],
): S3FileSchema | null {
  const own: S3FileConstraints =
    schema instanceof S3FileSchema ? schema._getConstraints() : {};
  const missing: S3FileConstraints = {};

  if (defaults?.maxFileSize !== undefined && own.maxSize === undefined) {
    missing.maxSize = defaults.maxFileSize;
  }
  if (
    defaults?.allowedFileTypes?.length &&
    !own.allowedTypes?.length &&
    !own.allowedExtensions?.length
  ) {
    missing.accept = defaults.allowedFileTypes;
  }
  return Object.keys(missing).length > 0 ? new S3FileSchema(missing) : null;
}

function both<T>(
  global: ((ctx: any) => Promise<void> | void) | undefined,
  own: ((ctx: T) => Promise<void> | void) | undefined,
): (ctx: T) => Promise<void> {
  return async (ctx) => {
    await global?.(ctx);
    await own?.(ctx);
  };
}

function isRecordOrNothing(
  value: unknown,
): value is Record<string, unknown> | undefined {
  return value == null || (typeof value === "object" && !Array.isArray(value));
}
