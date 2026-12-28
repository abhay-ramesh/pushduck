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
import { UploadError } from "../errors";
import { withConstraints, type FileRules, type Rejection } from "./file-rules";
import {
  rejectionOf,
  type S3FileMetadata,
  type S3LifecycleContext,
  type UploadRoute,
} from "./route";

type Hook<TExtra = unknown> = (
  ctx: S3LifecycleContext<any> & TExtra,
) => Promise<void> | void;

export interface EffectiveRoute {
  /** Refuses a batch larger than the route's `.maxFiles()`. */
  assertFileCount(count: number): void;
  /** Why this file is not acceptable here, or null when it is. */
  check(file: S3FileMetadata): Promise<Rejection | null>;
  /** The config's default metadata, under whatever middleware produced. */
  metadata(produced: unknown): unknown;
  onStart: Hook;
  onComplete: Hook<{ storagePath: string }>;
  onError: Hook<{ error: Error }>;
}

export function effectiveRoute(
  route: UploadRoute,
  config: UploadConfig,
): EffectiveRoute {
  const own = route._definition;
  const { hooks, defaults } = config;
  const rules = withDefaults(own.rules, defaults);
  const { maxFiles } = rules;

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

    check: (file) => rejectionOf({ ...own, rules }, file),

    metadata: (produced) =>
      defaults?.metadata && isRecordOrNothing(produced)
        ? { ...defaults.metadata, ...produced }
        : produced,

    onStart: both(hooks?.onUploadStart, own.onStart),
    onComplete: both(hooks?.onUploadComplete, own.onComplete),
    onError: both(hooks?.onUploadError, own.onError),
  };
}

/** Refuses routes that `security.requireAuth` says must not exist. */
export function assertAuthenticated(
  routes: Record<string, UploadRoute>,
  config: UploadConfig,
): void {
  if (!config.security?.requireAuth) return;

  const open = Object.entries(routes)
    .filter(([, route]) => route._definition.middleware.length === 0)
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

/** A route's rules, with the config's limits where it sets none of its own. */
function withDefaults(
  own: FileRules,
  defaults: UploadConfig["defaults"],
): FileRules {
  const unrestricted = !own.types?.length && !own.extensions?.length;

  return withConstraints(own, {
    maxSize: own.maxBytes === undefined ? defaults?.maxFileSize : undefined,
    accept: unrestricted ? defaults?.allowedFileTypes : undefined,
  });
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
