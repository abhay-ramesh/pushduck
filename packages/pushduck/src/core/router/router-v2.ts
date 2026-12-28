/**
 * The upload protocol, server side: presign a file, or open a multipart upload;
 * then finish it, on proof that this router started it.
 *
 * What a route allows is defined in `route.ts` and enforced through
 * `effective-route.ts`. This module decides when.
 */

import {
  assertAuthenticated,
  effectiveRoute,
  type EffectiveRoute,
} from "./effective-route";
import { declaredFile } from "./file-rules";
import { UploadConfig } from "../config/upload-config";
import { isRequestScoped, UploadError, type UploadErrorCode } from "../errors";
import {
  abortMultipartUpload,
  completeMultipartUpload,
  createMultipartUpload,
  listUploadedParts,
  presignUploadPart,
  type UploadedPart,
} from "../storage/multipart";
import { choosePartSize, partRange } from "../upload/multipart/plan";
import {
  COMPLETION_GRACE_SECONDS,
  MULTIPART_RECEIPT_SECONDS,
  newUploadId,
  openReceipt,
  sealReceipt,
} from "./receipt";
import {
  verifyCompletion,
  verifySession,
  type MultipartSession,
} from "./multipart-session";
import { normalizeServerError } from "../errors/from-pushduck-error";
import { createUniversalHandler } from "../handler/universal-handler";
import {
  deleteFile,
  fileExistsWithInfo,
  generatePresignedDownloadUrl,
  generatePresignedUploadUrl,
  getFileUrl,
} from "../storage/client";
import { resolveKey, sanitizeFilename, uniqueName } from "../storage/keys";
import type {
  PathContext,
  FileMetadata,
  RoutePathConfig,
  UploadPhase,
  UploadRoute,
} from "./route";

export type * from "./route";

// ========================================
// Object Keys
// ========================================

/** A fixed prefix names a folder, so `uploads/` and `uploads` are the same. */
function fixedPrefix(prefix: string | undefined): string[] {
  const trimmed = prefix?.replace(/\/+$/, "");
  return trimmed ? [trimmed] : [];
}

/**
 * The object key for one file: `{global prefix}/{prefix}/{name}`, or the
 * route's `generateKey`, through {@link resolveKey} either way.
 */
function objectKey<TMetadata>(
  ctx: PathContext<TMetadata>,
  paths: RoutePathConfig<TMetadata> = {},
): string {
  if (paths.generateKey) return resolveKey(paths.generateKey(ctx));

  const { prefix, name } = paths;
  const { globalConfig } = ctx;

  const nameOf = (): string => {
    if (typeof name === "function") return name(ctx);
    if (name === "original") return sanitizeFilename(ctx.file.name);
    // The global generateKey predates `name` and is the same thing: the part
    // of the key below the prefixes.
    if (!name && globalConfig.generateKey) {
      return globalConfig.generateKey(ctx.file, ctx.metadata);
    }
    return uniqueName(ctx.file.name);
  };

  return resolveKey(
    [
      ...fixedPrefix(globalConfig.prefix),
      // A computed prefix is kept verbatim, even when empty: an empty segment
      // is refused rather than silently removing the scope it was meant to add.
      ...(typeof prefix === "function" ? [prefix(ctx)] : fixedPrefix(prefix)),
      nameOf(),
    ].join("/"),
  );
}

// ========================================
// Router Implementation
// ========================================

/**
 * Secret used to sign multipart session and completion tokens.
 *
 * Reuses the provider's secret access key rather than introducing another
 * credential to configure and rotate. It must be the *secret*: the access key
 * ID is public — it is in the `X-Amz-Credential` of every presigned URL — so a
 * token keyed with it could be minted by anyone who has seen one upload.
 */
/** Presigned upload URLs live this long unless a route sets `expiresIn`. */
const DEFAULT_UPLOAD_EXPIRY_SECONDS = 3600;

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Middleware may return anything; a receipt stores an object. */
function asRecord(value: unknown): Record<string, unknown> {
  return isPlainRecord(value) ? value : {};
}

/** A file being admitted: what the client sent, and what middleware made of it. */
interface Admission {
  /** Kept as received: later requests of this upload rerun middleware on it. */
  readonly input: Record<string, unknown>;
  metadata: any;
}

function newAdmission(clientMetadata: unknown): Admission {
  const input = asRecord(clientMetadata);
  return { input, metadata: input };
}

/**
 * What a request after presign acts on: the receipt, or — for tokens issued
 * before receipts existed — the same shape reconstructed the old way.
 */
interface OpenUpload {
  route: string;
  key: string;
  file: FileMetadata;
  metadata: Record<string, unknown>;
  multipart?: { uploadId: string; partSize: number };
  /** The receipt's upload id; absent for legacy tokens. */
  id?: string;
  /** Issued before receipts: act on it the way it was issued. */
  legacy?: boolean;
}

function requireMultipart(upload: OpenUpload): {
  uploadId: string;
  partSize: number;
} {
  if (!upload.multipart) {
    throw new UploadError(
      "BAD_REQUEST",
      "This upload is not a multipart upload",
    );
  }
  return upload.multipart;
}

function multipartSessionSecret(config: UploadConfig): string {
  const { secretAccessKey } = config.provider as { secretAccessKey?: unknown };

  if (typeof secretAccessKey !== "string" || !secretAccessKey) {
    throw new UploadError(
      "CONFIG_INVALID",
      "Signing upload tokens needs the provider's secretAccessKey",
    );
  }

  return secretAccessKey;
}

export type RouterDefinition = Record<string, UploadRoute<any>>;

export class UploadRouter<
  TRoutes extends RouterDefinition = Record<string, any>,
> {
  private config: UploadConfig;
  private routes: TRoutes;

  /** Each route with the config's defaults and hooks applied, resolved once. */
  readonly #effective = new Map<keyof TRoutes, EffectiveRoute>();

  constructor(routes: TRoutes, config: UploadConfig) {
    assertAuthenticated(routes, config);
    this.routes = routes;
    this.config = config;
  }

  #effectiveRoute(name: keyof TRoutes): EffectiveRoute {
    let effective = this.#effective.get(name);
    if (!effective) {
      effective = effectiveRoute(this.routes[name], this.config);
      this.#effective.set(name, effective);
    }
    return effective;
  }

  getRoute<K extends keyof TRoutes>(routeName: K): TRoutes[K] | undefined {
    return this.routes[routeName];
  }

  getRouteNames(): (keyof TRoutes)[] {
    return Object.keys(this.routes);
  }

  /**
   * Per-method Web-standard handlers.
   *
   * Use this where a framework wants named method exports:
   *
   * ```typescript
   * // Next.js App Router
   * export const { GET, POST } = uploadRouter.handlers;
   * ```
   *
   * @see {@link UploadRouter.handler} for frameworks that mount a single catch-all.
   */
  get handlers() {
    return createUniversalHandler(this, this.config);
  }

  /**
   * A single Web-standard handler that dispatches on the request method.
   *
   * Most frameworks mount one catch-all route rather than per-method exports,
   * and this is the shape they want:
   *
   * ```typescript
   * // Hono
   * app.all("/api/upload/*", (c) => uploadRouter.handler(c.req.raw));
   *
   * // Elysia
   * app.all("/api/upload/*", ({ request }) => uploadRouter.handler(request));
   *
   * // Astro
   * export const ALL = ({ request }) => uploadRouter.handler(request);
   *
   * // Bun / Deno / Cloudflare Workers
   * export default { fetch: uploadRouter.handler };
   * ```
   *
   * Unsupported methods get a `405` with an `Allow` header rather than falling
   * through to the framework's 404, so a misconfigured mount is diagnosable.
   *
   * @param request - Web-standard `Request`
   * @returns Web-standard `Response`
   */
  get handler(): (request: Request) => Promise<Response> {
    const handlers = this.handlers;
    const allowed = Object.keys(handlers);

    return (request: Request): Promise<Response> => {
      const method = request.method?.toUpperCase();
      const handle = handlers[method as keyof typeof handlers];

      if (!handle) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: false,
              error: `Method ${method ?? "unknown"} not allowed`,
            }),
            {
              status: 405,
              headers: {
                "Content-Type": "application/json",
                Allow: allowed.join(", "),
              },
            },
          ),
        );
      }

      return handle(request);
    };
  }

  /**
   * Decides whether one file may be uploaded, and where it goes: middleware,
   * then the route's limits, then the start hooks, then the key. A single PUT
   * and a multipart upload are admitted here alike.
   *
   * `admission.metadata` follows the chain as it runs, so a caller that
   * catches an error can still tell `onError` what was known by then.
   */
  async #admit<K extends keyof TRoutes>(
    routeName: K,
    req: Request,
    file: FileMetadata,
    admission: Admission,
  ): Promise<string> {
    const { middleware, paths } = this.routes[routeName]._definition;
    const effective = this.#effectiveRoute(routeName);

    for (const step of middleware) {
      admission.metadata = await step({
        req,
        file,
        metadata: admission.metadata,
        phase: "presign",
      });
    }
    admission.metadata = effective.metadata(admission.metadata);

    const problem = await effective.check(file);
    if (problem) {
      throw new UploadError(problem.code, problem.message, {
        meta: { file: file.name, size: file.size, type: file.type },
      });
    }

    await effective.onStart({ file, metadata: admission.metadata });

    return objectKey(
      {
        file: { name: file.name, type: file.type },
        metadata: admission.metadata,
        globalConfig: this.config.paths ?? {},
        routeName: String(routeName),
      },
      paths,
    );
  }

  /**
   * Generate presigned URLs for file uploads with client-side metadata support.
   *
   * This method orchestrates the complete presigned URL generation workflow:
   * 1. Validates the route exists
   * 2. Runs middleware chain (client metadata → enriched metadata)
   * 3. Validates files against schema
   * 4. Calls onUploadStart hooks
   * 5. Generates hierarchical file paths
   * 6. Creates presigned upload URLs
   *
   * @template K - Route name type from router definition
   * @param routeName - Name of the upload route
   * @param req - Request object for accessing headers, etc.
   * @param files - Array of file metadata (name, size, type)
   * @param metadata - Optional client-provided metadata (untrusted)
   * @returns Array of presigned URL responses
   *
   * @remarks
   * **Metadata Flow:**
   * 1. Client sends metadata from UI (untrusted)
   * 2. Handler extracts and forwards to router
   * 3. Router passes to middleware chain
   * 4. Middleware validates/enriches metadata
   * 5. Enriched metadata used in hooks and path generation
   *
   * **Security Model:**
   * - Client metadata is UNTRUSTED user input
   * - Middleware MUST validate and sanitize
   * - Server should OVERRIDE critical fields (userId, role, etc.)
   * - Never trust client identity claims
   *
   * @security
   * ⚠️ CRITICAL: Client metadata is untrusted.
   *
   * Middleware must validate all client metadata before use:
   * ```typescript
   * .middleware(async ({ req, metadata }) => {
   *   const user = await authenticateUser(req);
   *
   *   return {
   *     // Client metadata (validate before use)
   *     albumId: validateUUID(metadata?.albumId),
   *     tags: sanitizeTags(metadata?.tags),
   *
   *     // Server metadata (trusted)
   *     userId: user.id,  // From auth, NOT from client
   *     role: user.role,   // From auth, NOT from client
   *   };
   * });
   * ```
   *
   * @example Basic usage (no client metadata)
   * ```typescript
   * const results = await router.generatePresignedUrls(
   *   'imageUpload',
   *   request,
   *   [{ name: 'photo.jpg', size: 1024000, type: 'image/jpeg' }]
   * );
   * ```
   *
   * @example With client metadata
   * ```typescript
   * const results = await router.generatePresignedUrls(
   *   'imageUpload',
   *   request,
   *   [{ name: 'photo.jpg', size: 1024000, type: 'image/jpeg' }],
   *   { albumId: 'abc123', tags: ['vacation'] }  // Client metadata
   * );
   * ```
   *
   * @throws {Error} If route not found or validation fails
   */
  async generatePresignedUrls<K extends keyof TRoutes>(
    routeName: K,
    req: Request,
    files: FileMetadata[],
    metadata?: any,
  ): Promise<PresignedUrlResponse[]> {
    const route = this.getRoute(routeName);
    if (!route) {
      throw new UploadError(
        "NOT_FOUND",
        `Route "${String(routeName)}" not found`,
        { meta: { route: String(routeName) } },
      );
    }

    const routeConfig = route._definition;
    const effective = this.#effectiveRoute(routeName);
    effective.assertFileCount(files.length);
    const uploadConfig = this.config;
    const results: PresignedUrlResponse[] = [];

    for (const file of files.map(declaredFile)) {
      // Outside the try, so `onError` gets whatever middleware had produced.
      const admission = newAdmission(metadata);

      try {
        const key = await this.#admit(routeName, req, file, admission);
        const { input, metadata: fileMetadata } = admission;

        const presignedResult = await generatePresignedUploadUrl(uploadConfig, {
          key,
          contentType: file.type,
          contentLength: file.size,
          expiresIn: routeConfig.expiresIn,
        });

        results.push({
          success: true,
          file,
          presignedUrl: presignedResult.url,
          key: presignedResult.key,
          requiredHeaders: presignedResult.requiredHeaders,
          metadata: fileMetadata,
          /**
           * The upload's receipt: the server's sealed record of this
           * decision. Completion reads the key, the file and the metadata
           * back from it instead of trusting the request, so a caller can
           * neither finish someone else's upload nor rewrite what middleware
           * decided. Required at completion unless a route opts out with
           * `requireCompletionToken(false)` for older clients.
           */
          completionToken: await sealReceipt(
            multipartSessionSecret(uploadConfig),
            {
              v: 2,
              id: newUploadId(),
              route: String(routeName),
              key: presignedResult.key,
              file: { name: file.name, type: file.type, size: file.size },
              input,
              metadata: asRecord(fileMetadata),
              exp:
                nowSeconds() +
                (this.#routeExpiry(routeName) ??
                  DEFAULT_UPLOAD_EXPIRY_SECONDS) +
                COMPLETION_GRACE_SECONDS,
            },
          ),
        });
      } catch (error) {
        const err = normalizeServerError(error);

        await effective.onError({
          file,
          metadata: admission.metadata,
          error: err,
        });

        // A request-scoped failure — rejected auth, exhausted quota, bad
        // credentials — is not a property of this file. Abort the batch so the
        // handler answers with the real status instead of a 200 containing N
        // copies of the same problem.
        if (isRequestScoped(err.code)) throw err;

        results.push({
          success: false,
          file,
          error: err.message,
          code: err.code,
        });
      }
    }

    return results;
  }

  // Handle upload completion notification
  /**
   * Starts a multipart upload for one file.
   *
   * Runs the same middleware chain, validation and path generation as a
   * single-PUT presign — a large file must not bypass the auth and constraints
   * a small one is subject to.
   *
   * Returns an opaque session token rather than a raw `{ key, uploadId }`, so
   * the later calls cannot be pointed at an object the caller never created.
   */
  async initMultipartUpload<K extends keyof TRoutes>(
    routeName: K,
    req: Request,
    sent: FileMetadata,
    metadata?: any,
  ): Promise<{
    session: string;
    key: string;
    partSize: number;
    partCount: number;
    metadata: any;
  }> {
    const route = this.getRoute(routeName);
    if (!route) {
      throw new UploadError(
        "NOT_FOUND",
        `Route "${String(routeName)}" not found`,
      );
    }

    const uploadConfig = this.config;
    const file = declaredFile(sent);
    const admission = newAdmission(metadata);
    const key = await this.#admit(routeName, req, file, admission);
    const { input, metadata: fileMetadata } = admission;

    const partSize = choosePartSize(file.size, {
      partSize: uploadConfig.multipart?.partSize,
    });
    const partCount = Math.max(1, Math.ceil(file.size / partSize));

    const created = await createMultipartUpload(uploadConfig, {
      key,
      contentType: file.type,
    });

    // The multipart session *is* the upload's receipt, with the part plan
    // attached: every part request and the final assembly read it back.
    const session = await sealReceipt(multipartSessionSecret(uploadConfig), {
      v: 2,
      id: newUploadId(),
      route: String(routeName),
      key: created.key,
      file: { name: file.name, type: file.type, size: file.size },
      input,
      metadata: asRecord(fileMetadata),
      multipart: { uploadId: created.uploadId, partSize },
      exp: nowSeconds() + MULTIPART_RECEIPT_SECONDS,
    });

    return {
      session,
      key: created.key,
      partSize,
      partCount,
      metadata: fileMetadata,
    };
  }

  /**
   * Presigns a batch of part uploads.
   *
   * Batched because this is the hot path — a 5 GiB file at the 5 MiB floor is
   * over a thousand parts, and one HTTP round trip per signature would dominate
   * the transfer.
   */
  async signMultipartParts<K extends keyof TRoutes>(
    routeName: K,
    req: Request,
    input: { session: unknown; partNumbers: number[] },
  ): Promise<Array<{ partNumber: number; url: string; size: number }>> {
    const uploadConfig = this.config;
    const upload = await this.#openUpload(
      routeName,
      req,
      input.session,
      "upload",
    );
    const plan = requireMultipart(upload);

    const maxPart = Math.max(1, Math.ceil(upload.file.size / plan.partSize));

    return Promise.all(
      input.partNumbers.map(async (partNumber) => {
        // A part number outside the plan would sign a write past the end of
        // the object the session was created for.
        if (
          !Number.isInteger(partNumber) ||
          partNumber < 1 ||
          partNumber > maxPart
        ) {
          throw new UploadError(
            "BAD_REQUEST",
            `Part number ${partNumber} is outside this upload`,
            { meta: { partNumber, maxPart } },
          );
        }

        const range = partRange(partNumber, plan.partSize, upload.file.size);
        const url = await presignUploadPart(uploadConfig, {
          key: upload.key,
          uploadId: plan.uploadId,
          partNumber,
          contentLength: range.size,
          expiresIn: this.#routeExpiry(routeName),
        });

        return { partNumber, url, size: range.size };
      }),
    );
  }

  /**
   * Stitches the parts, then finishes the upload exactly as a single-PUT
   * completion does — same hook, same metadata, same guarantees — so nothing
   * about an upload's outcome depends on how large the file was.
   */
  async completeMultipartUpload<K extends keyof TRoutes>(
    routeName: K,
    req: Request,
    input: {
      session: unknown;
      parts: UploadedPart[];
      /** @deprecated Ignored: the file is read from the receipt. */
      file?: FileMetadata;
      /** @deprecated Ignored: the metadata is read from the receipt. */
      metadata?: any;
    },
  ): Promise<CompletionResponse> {
    const upload = await this.#openUpload(
      routeName,
      req,
      input.session,
      "complete",
    );
    const plan = requireMultipart(upload);

    await completeMultipartUpload(this.config, {
      key: upload.key,
      uploadId: plan.uploadId,
      parts: input.parts,
    });

    // A v1 session never carried the file or the metadata; it keeps the
    // behaviour it had, the body's claims, until it is removed.
    return this.#finalize(
      routeName,
      upload.legacy
        ? {
            ...upload,
            file: input.file ?? upload.file,
            metadata: input.metadata ?? {},
          }
        : upload,
      { verified: true },
    );
  }

  /** Discards a multipart upload. Abandoned parts are billed until removed. */
  async abortMultipartUpload<K extends keyof TRoutes>(
    routeName: K,
    req: Request,
    input: { session: unknown },
  ): Promise<{ success: true }> {
    const upload = await this.#openUpload(
      routeName,
      req,
      input.session,
      "upload",
    );

    await abortMultipartUpload(this.config, {
      key: upload.key,
      uploadId: requireMultipart(upload).uploadId,
    });

    return { success: true };
  }

  /**
   * Lists the parts the provider actually holds, for resume.
   *
   * The authority over local state: a client's record can be stale, can have
   * been written before a request actually failed, or can belong to a
   * different file.
   */
  async listMultipartParts<K extends keyof TRoutes>(
    routeName: K,
    req: Request,
    input: { session: unknown },
  ): Promise<UploadedPart[]> {
    const upload = await this.#openUpload(
      routeName,
      req,
      input.session,
      "upload",
    );

    return listUploadedParts(this.config, {
      key: upload.key,
      uploadId: requireMultipart(upload).uploadId,
    });
  }

  /**
   * Reads an upload's receipt back for a request after presign, and
   * authorises the caller for it.
   *
   * Middleware runs over the same `file` and client `metadata` presign saw,
   * with `phase` saying which request this is; its return value is discarded —
   * the upload's metadata was decided at presign and is in the receipt. A
   * receipt minted for one route never acts on another, even for a caller
   * authorised on both.
   *
   * Multipart sessions issued before receipts existed are still accepted for
   * one release, with the behaviour they had: middleware over a placeholder.
   */
  async #openUpload<K extends keyof TRoutes>(
    routeName: K,
    req: Request,
    token: unknown,
    phase: Exclude<UploadPhase, "presign">,
  ): Promise<OpenUpload> {
    const route = this.getRoute(routeName);
    if (!route) {
      throw new UploadError(
        "NOT_FOUND",
        `Route "${String(routeName)}" not found`,
      );
    }

    const routeConfig = route._definition;
    const secret = multipartSessionSecret(this.config);
    const receipt = await openReceipt(secret, token);

    if (receipt) {
      for (const middleware of routeConfig.middleware) {
        await middleware({
          req,
          file: receipt.file,
          metadata: receipt.input,
          phase,
        });
      }

      if (receipt.route !== String(routeName)) {
        throw new UploadError(
          "FORBIDDEN",
          "This upload does not belong to this route",
        );
      }

      return receipt;
    }

    // ── v1 multipart session (deprecated; remove in 0.9) ──────────────────
    // Verified before middleware runs: a forged session never reaches app code.
    const session: MultipartSession = await verifySession(secret, token);
    if (session.route !== String(routeName)) {
      throw new UploadError(
        "FORBIDDEN",
        "Session does not belong to this route",
      );
    }

    for (const middleware of routeConfig.middleware) {
      await middleware({
        req,
        file: { name: "", size: 0, type: "" },
        metadata: {},
        phase,
      });
    }

    return {
      route: session.route,
      key: session.key,
      file: { name: "", type: "", size: session.totalSize },
      metadata: {},
      multipart: { uploadId: session.uploadId, partSize: session.partSize },
      legacy: true,
    };
  }

  /** Upload expiry for a route, falling back to the global default. */
  #routeExpiry<K extends keyof TRoutes>(routeName: K): number | undefined {
    const config = this.getRoute(routeName)?._definition;
    const expiresIn = config?.expiresIn as
      number | { upload?: number; download?: number } | undefined;

    return typeof expiresIn === "number" ? expiresIn : expiresIn?.upload;
  }

  /**
   * Finishes single-PUT uploads.
   *
   * Each completion presents the receipt its presign issued. The receipt is
   * the authority on what is being finished — which key, which file, which
   * metadata — so nothing in the request body can redirect a completion to
   * someone else's object or rewrite what middleware decided at presign. The
   * route's middleware still runs, over the same input as at presign, so a
   * caller who has signed out (or lost access) since then is refused; its
   * return value is not used.
   *
   * Caller first, then object: an anonymous caller gets the 401 that tells
   * them to sign in, not a 403 about a token they could not have.
   */
  async handleUploadComplete<K extends keyof TRoutes>(
    routeName: K,
    req: Request,
    completions: UploadCompletion[],
  ): Promise<CompletionResponse[]> {
    const route = this.getRoute(routeName);
    if (!route) {
      throw new UploadError(
        "NOT_FOUND",
        `Route "${String(routeName)}" not found`,
        { meta: { route: String(routeName) } },
      );
    }

    const routeConfig = route._definition;
    const middlewareChain = routeConfig.middleware;
    const secret = multipartSessionSecret(this.config);
    const mismatch = () =>
      new UploadError(
        "FORBIDDEN",
        "This completion does not match the upload it was issued for",
        { meta: { reason: "completion-token-mismatch" } },
      );

    // Authorise every completion before running any hook, so one forged entry
    // fails the request without half the batch having been applied.
    const authorized: Array<{ upload: OpenUpload; verified: boolean }> = [];

    for (const completion of completions) {
      // Every token is checked before middleware runs, so a forged or expired
      // one is refused without app code ever seeing phase "complete" with
      // input the server did not seal.
      const receipt = await openReceipt(secret, completion.completionToken);

      if (receipt) {
        for (const middleware of middlewareChain) {
          await middleware({
            req,
            file: receipt.file,
            metadata: receipt.input,
            phase: "complete",
          });
        }

        if (
          receipt.route !== String(routeName) ||
          receipt.key !== completion.key ||
          receipt.multipart
        ) {
          throw mismatch();
        }

        authorized.push({ upload: receipt, verified: true });
        continue;
      }

      // ── no receipt: a v1 token or no token (deprecated; remove in 0.9) ──
      let verified = false;
      if (completion.completionToken !== undefined) {
        const claim = await verifyCompletion(
          secret,
          completion.completionToken,
        );
        if (claim.key !== completion.key || claim.route !== String(routeName)) {
          throw mismatch();
        }
        verified = true;
      } else if (routeConfig.requireCompletionToken !== false) {
        // Authenticate first, so an anonymous caller gets 401 rather than 403
        // (the protocol's order), over no input: nothing in this request is
        // trusted, and it is refused either way.
        for (const middleware of middlewareChain) {
          await middleware({
            req,
            file: completion.file,
            metadata: {},
            phase: "complete",
          });
        }
        throw new UploadError(
          "FORBIDDEN",
          "This route requires the completion token issued at presign",
          { meta: { reason: "completion-token-missing" } },
        );
      }

      // An upload presigned by the previous version and completed after the
      // deploy keeps the behaviour it was issued under: middleware over the
      // metadata the client echoes back.
      let fileMetadata: unknown = completion.metadata || {};
      for (const middleware of middlewareChain) {
        fileMetadata = await middleware({
          req,
          file: completion.file,
          metadata: fileMetadata as Record<string, unknown>,
          phase: "complete",
        });
      }

      authorized.push({
        upload: {
          route: String(routeName),
          key: completion.key,
          file: completion.file,
          metadata: asRecord(fileMetadata),
          legacy: true,
        },
        verified,
      });
    }

    const results: CompletionResponse[] = [];

    for (const { upload, verified } of authorized) {
      try {
        results.push(await this.#finalize(routeName, upload, { verified }));
      } catch (error) {
        const err = normalizeServerError(error);

        await this.#effectiveRoute(routeName).onError({
          file: upload.file,
          metadata: upload.metadata,
          error: err,
        });

        results.push({
          success: false,
          key: upload.key,
          error: err.message,
          code: err.code,
        });
      }
    }

    return results;
  }

  /**
   * The one place an upload is finished, for single-PUT and multipart alike.
   *
   * 1. **Observe the object.** Everything the client said about the file was
   *    a claim: a presigned PUT does not bind the bytes that arrive to the
   *    declared size, and the browser chooses the Content-Type. So the
   *    provider is asked what it holds. Nothing there means the upload never
   *    happened; an object that breaks the route's rules — too large, a type
   *    it does not accept — is deleted, so the route's limits hold for what is
   *    stored and not only for what was declared.
   * 2. **Run the hook** with the upload's authoritative record: the metadata
   *    sealed at presign and the file as observed.
   *
   * A presigned download URL is a read capability on the object, so it is
   * issued only when the caller proved, with a receipt or v1 token, that they
   * presigned this key.
   */
  async #finalize<K extends keyof TRoutes>(
    routeName: K,
    upload: OpenUpload,
    { verified }: { verified: boolean },
  ): Promise<CompletionResponse> {
    const routeConfig = this.getRoute(routeName)!._definition;

    // A 403 here throws STORAGE_ACCESS_DENIED: an upload that cannot be
    // verified is not accepted.
    const object = await fileExistsWithInfo(this.config, upload.key);
    if (!object) {
      throw new UploadError(
        "NOT_FOUND",
        "No object was uploaded to this key — the upload did not finish",
        { meta: { key: upload.key } },
      );
    }

    const file: FileMetadata = {
      name: upload.file.name,
      size: object.size,
      type: object.contentType,
    };

    const effective = this.#effectiveRoute(routeName);
    const problem = await effective.check(file);
    if (problem) {
      await deleteFile(this.config, upload.key);
      throw new UploadError(
        problem.code,
        `The stored file was rejected and removed: ${problem.message}`,
        { meta: { key: upload.key, size: file.size, type: file.type } },
      );
    }

    const url = getFileUrl(this.config, upload.key);

    const presignedUrl = verified
      ? await generatePresignedDownloadUrl(
          this.config,
          upload.key,
          routeConfig.downloadExpiresIn ?? 3600,
        )
      : undefined;

    await effective.onComplete({
      uploadId: upload.id,
      file,
      object,
      metadata: upload.metadata,
      storagePath: upload.key,
      publicUrl: url,
      presignedUrl,
      // deprecated aliases
      url,
      key: upload.key,
    });

    return {
      success: true,
      key: upload.key,
      storagePath: upload.key,
      url,
      publicUrl: url,
      presignedUrl,
      file,
    };
  }
}

// ========================================
// Response Types
// ========================================

export interface PresignedUrlResponse {
  success: boolean;
  file: FileMetadata;
  presignedUrl?: string;
  key?: string;
  /** Headers the client must send with the PUT request. See {@link PresignedUrlResult.requiredHeaders}. */
  requiredHeaders?: Record<string, string>;
  metadata?: any;
  /**
   * Opaque token binding this key to this route.
   *
   * Echo it back on `action=complete`. Additive in protocol v1: a client that
   * omits it still completes, unless the route calls
   * `requireCompletionToken()`.
   */
  completionToken?: string;
  error?: string;
  /** Why this file failed, when `success` is false. Branch on this, not `error`. */
  code?: UploadErrorCode;
}

export interface UploadCompletion {
  key: string;
  file: FileMetadata;
  metadata?: any;
  /** The token issued for this key at presign, if the client kept it. */
  completionToken?: string;
}

export interface CompletionResponse {
  success: boolean;
  /** Permanent storage path — store this in your database. */
  storagePath?: string;
  /** Public URL — store this in your database. */
  publicUrl?: string;
  /** Temporary presigned download URL — expires in ~1 hour, do not store. */
  presignedUrl?: string;
  /** @deprecated Use `storagePath` instead. */
  key: string;
  /**
   * The object's permanent public URL — your `customDomain` when one is
   * configured, otherwise the provider URL. Unsigned, never expires, keeps
   * CDN caching intact.
   *
   * @deprecated Use `publicUrl` (same value) for public buckets, or
   * `presignedUrl` for private ones.
   */
  url?: string;
  file?: FileMetadata;
  error?: string;
  /**
   * Why this file failed, when `success` is false: `NOT_FOUND` when nothing
   * was uploaded to the key, `VALIDATION_FAILED` when the stored object broke
   * the route's rules and was removed. Branch on this, not `error`.
   */
  code?: UploadErrorCode;
}

// ========================================
// Factory Functions
// ========================================

/**
 * ✅ Config-aware router factory
 * Creates router with explicit config dependency
 */
export function createS3RouterWithConfig<TRoutes extends RouterDefinition>(
  routes: TRoutes,
  config: UploadConfig,
): UploadRouter<TRoutes> {
  return new UploadRouter(routes, config);
}

// ========================================
// Type Inference Utilities
// ========================================

export type InferRouterRoutes<T> =
  T extends UploadRouter<infer TRoutes> ? TRoutes : never;

export type InferRouteMetadata<T> =
  T extends UploadRoute<infer TMetadata> ? TMetadata : never;

export type GetRoute<TRouter, TRouteName> =
  TRouter extends UploadRouter<infer TRoutes>
    ? TRouteName extends keyof TRoutes
      ? TRoutes[TRouteName]
      : never
    : never;
