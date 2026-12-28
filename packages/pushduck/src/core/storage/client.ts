/**
 * @fileoverview Lightweight S3 Client Implementation using aws4fetch
 *
 * This module replaces the heavy AWS SDK v3 with a minimal 6.4kB alternative
 * that provides the same functionality with ~99% bundle size reduction.
 *
 * Features:
 * - Multi-provider support (AWS S3, Cloudflare R2, DigitalOcean Spaces, MinIO)
 * - Presigned URL generation for secure uploads/downloads
 * - File operations (upload, download, delete, list, metadata)
 * - Progress tracking and validation
 * - Type-safe configuration with comprehensive error handling
 *
 * @example Basic Usage
 * ```typescript
 * import { generatePresignedUploadUrl, uploadFileToS3 } from 'pushduck/server';
 *
 * // Generate presigned URL
 * const result = await generatePresignedUploadUrl(config, {
 *   key: 'uploads/image.jpg',
 *   contentType: 'image/jpeg',
 *   expiresIn: 3600,
 * });
 *
 * // Upload file directly
 * const url = await uploadFileToS3(config, file, 'uploads/document.pdf', {
 *   contentType: 'application/pdf',
 *   onProgress: (progress) => console.log(`${progress.percentage}%`),
 * });
 * ```
 *
 * @example Multi-Provider Configuration
 * ```typescript
 * // AWS S3
 * const awsConfig = createUploadConfig()
 *   .provider("aws", { bucket: "my-bucket", region: "us-east-1" })
 *   .build();
 *
 * // Cloudflare R2
 * const r2Config = createUploadConfig()
 *   .provider("cloudflareR2", {
 *     accountId: "...",
 *     bucket: "my-bucket",
 *     region: "auto"
 *   })
 *   .build();
 *
 * // Both use the same API
 * const files = await listFiles(awsConfig.config);
 * const r2Files = await listFiles(r2Config.config);
 * ```
 *
 */

import { AwsClient } from "aws4fetch";
import type { UploadConfig } from "../config";
import {
  bucketApiUrl,
  encodeRfc3986,
  objectApiUrl,
  toStorageTarget,
  type ProviderConfig,
  type StorageTarget,
} from "../providers/providers";
import { toUploadError, UploadError, type UploadErrorCode } from "../errors";
import { sanitizeFilename } from "./keys";
import { createConfigError, createS3Error } from "../types/errors";
import { logger } from "../utils/logger";
import { md5Base64 } from "../utils/md5";
import {
  contentDisposition,
  type ContentDispositionType,
} from "./content-disposition";

// ========================================
// Configuration Helper
// ========================================

/**
 * A provider's {@link StorageTarget} plus the client's debug flag.
 *
 * @internal
 */
type ClientTarget = StorageTarget & { debug: boolean };

/**
 * Resolves the provider config to the target every request is built from.
 *
 * @internal
 */
function resolveTarget(
  config: ProviderConfig,
  options: { debug?: boolean } = {},
): ClientTarget {
  return { ...toStorageTarget(config), debug: options.debug ?? false };
}

// ========================================
// AWS Client Factory
// ========================================

let awsClientInstance: AwsClient | null = null;

/**
 * Creates and caches an AWS client instance using aws4fetch
 */
/**
 * Creates and caches an AWS client instance using aws4fetch.
 * This function creates a lightweight S3-compatible client that works with multiple providers.
 * The client is cached for performance and reused across requests.
 *
 * @param uploadConfig - Optional upload configuration. If not provided, uses global config.
 * @returns Configured AwsClient instance
 * @throws {Error} If configuration is missing or invalid
 *
 * @example Basic Usage
 * ```typescript
 * const client = createS3Client(config);
 *
 * // Use with aws4fetch methods
 * const response = await client.fetch('https://bucket.s3.amazonaws.com/file.jpg');
 * ```
 *
 * @example Provider-Specific Clients
 * ```typescript
 * // AWS S3 client
 * const awsClient = createS3Client(awsConfig);
 *
 * // Cloudflare R2 client
 * const r2Client = createS3Client(r2Config);
 *
 * // Both use the same interface
 * ```
 *
 */
export function createS3Client(uploadConfig?: UploadConfig): AwsClient {
  if (awsClientInstance && !uploadConfig) {
    return awsClientInstance;
  }

  if (!uploadConfig) {
    throw new Error("UploadConfig is required");
  }

  const config = resolveTarget(uploadConfig.provider, {
    debug: uploadConfig.debug,
  });

  if (!config.accessKeyId || !config.secretAccessKey || !config.bucket) {
    throw createConfigError(
      "Missing required S3 configuration. Please check your upload configuration.",
      {
        operation: "create-s3-client",
        provider: uploadConfig.provider.provider,
        bucket: config.bucket,
      },
    );
  }

  // Create aws4fetch client with provider-specific configuration
  const clientConfig: any = {
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region: config.region,
  };

  // aws4fetch adds `X-Amz-Security-Token` to the canonical request when this
  // is set, which is what makes an STS credential valid. Assigned rather than
  // included above so that permanent credentials produce no such parameter at
  // all — S3 treats an empty one as present and fails the signature.
  if (config.sessionToken) {
    clientConfig.sessionToken = config.sessionToken;
  }

  // aws4fetch infers the service from an amazonaws.com host; any other
  // endpoint has to name it. The target's region is already the one to sign
  // with — each provider decides it.
  if (config.endpoint) {
    clientConfig.service = "s3";
  }

  awsClientInstance = new AwsClient(clientConfig);

  if (config.debug) {
    logger.s3Operation("client-created", {
      region: config.region,
      endpoint: config.endpoint || "default",
      bucket: config.bucket,
      forcePathStyle: config.forcePathStyle,
    });
  }

  return awsClientInstance;
}

/**
 * Resets the AWS client instance (useful for testing)
 */
export function resetS3Client(): void {
  awsClientInstance = null;
}

// ========================================
// S3 URL Builder
// ========================================

/**
 * Builds the URL of the provider's S3 **API** endpoint for a key.
 *
 * Every request that talks to the storage provider — signed or not, GET,
 * HEAD, PUT or DELETE — must be addressed here. This function never returns
 * a `customDomain`: a custom domain is a read-only CDN front and does not
 * serve the S3 API.
 *
 * Use {@link buildCdnUrl} for URLs handed to end users.
 */
function buildApiUrl(key: string, config: ClientTarget): string {
  return objectApiUrl(config, key);
}

/**
 * Presigns a request against the provider's S3 API endpoint.
 *
 * This is the only way the codebase produces a presigned URL. Callers pass a
 * key, never a URL, so there is no opportunity to sign the wrong host — the
 * mistake that caused #168, where the download URL was built from the custom
 * domain and every signature was rejected.
 *
 * `query` carries parameters that must be covered by the signature: multipart
 * `partNumber`/`uploadId`, or a download's `response-content-disposition`.
 * They are part of the canonical request, so they are set *before* signing.
 *
 * @internal
 */
export async function presignApiRequest(
  uploadConfig: UploadConfig,
  options: {
    key: string;
    method: "GET" | "PUT";
    expiresIn: number;
    query?: Record<string, string>;
    headers?: Record<string, string>;
  },
): Promise<string> {
  const awsClient = createS3Client(uploadConfig);
  const config = resolveTarget(uploadConfig.provider);

  // Always the API endpoint. A custom domain cannot serve the S3 API, and
  // `host` is part of the SigV4 canonical request so it cannot be swapped
  // after signing.
  const url = new URL(buildApiUrl(options.key, config));
  for (const [name, value] of Object.entries(options.query ?? {})) {
    url.searchParams.set(name, value);
  }
  url.searchParams.set("X-Amz-Expires", options.expiresIn.toString());

  const signedRequest = await awsClient.sign(
    new Request(url.toString(), {
      method: options.method,
      headers: options.headers,
    }),
    // Every header passed here is one the caller means to bind. aws4fetch
    // otherwise drops `content-length` and `content-type` from the signature
    // without a word.
    { aws: { signQuery: true, allHeaders: true } },
  );

  // aws4fetch signs the RFC 3986 encoding of the query but returns it
  // serialised by URLSearchParams, which writes a space as "+" — a space only
  // under form-encoding rules (the AWS SDKs send %20). A filename in
  // `response-content-disposition` routinely contains spaces, so the URL is
  // re-serialised in the exact encoding the signature was computed over,
  // leaving the server nothing to interpret.
  const signed = new URL(signedRequest.url);
  signed.search = [...signed.searchParams]
    .map(([name, value]) => `${encodeRfc3986(name)}=${encodeRfc3986(value)}`)
    .join("&");
  return signed.toString();
}

/**
 * Builds the public, end-user-facing URL for a key — the custom domain / CDN
 * URL when one is configured, otherwise the plain provider URL.
 *
 * This URL is **never** signed. It is what you hand to a browser for a
 * publicly readable object. Signing anything built here produces a signature
 * over a host that does not serve the S3 API, which the provider rejects;
 * that was #168.
 *
 * Use {@link buildApiUrl} for anything that talks to the provider.
 */
function buildCdnUrl(key: string, config: ClientTarget): string {
  // createProvider stores customDomain with a scheme and no trailing slash.
  if (config.customDomain) {
    return `${config.customDomain}/${key}`;
  }

  // Fall back to S3 URL for public access
  if (config.endpoint) {
    // Custom endpoint (MinIO, R2, etc.)
    const baseUrl = config.endpoint.replace(/\/$/, "");
    if (config.forcePathStyle !== false) {
      return `${baseUrl}/${config.bucket}/${key}`;
    } else {
      // Virtual hosted-style for custom endpoints (e.g., Backblaze B2)
      const url = new URL(baseUrl);
      url.hostname = `${config.bucket}.${url.hostname}`;
      return `${url.origin}/${key}`;
    }
  }

  // Standard AWS S3 URL
  if (config.forcePathStyle) {
    return `https://s3.${config.region}.amazonaws.com/${config.bucket}/${key}`;
  } else {
    return `https://${config.bucket}.s3.${config.region}.amazonaws.com/${key}`;
  }
}

// ========================================
// Presigned URL Generation
// ========================================

/**
 * Options for generating presigned URLs for file uploads.
 * These URLs allow clients to upload files directly to S3 without exposing credentials.
 *
 * @interface PresignedUrlOptions
 *
 * @example
 * ```typescript
 * const options: PresignedUrlOptions = {
 *   key: 'uploads/user-123/avatar.jpg',
 *   contentType: 'image/jpeg',
 *   contentLength: 1024000, // 1MB
 *   expiresIn: 3600, // 1 hour
 *   metadata: {
 *     userId: '123',
 *     uploadedBy: 'web-app',
 *   },
 * };
 * ```
 */
export interface PresignedUrlOptions {
  /** S3 object key (file path) where the file will be stored */
  key: string;
  /** MIME type of the file (optional to avoid signing issues) */
  contentType?: string;
  /**
   * Exact size of the body in bytes. Signed into the URL, so storage refuses a
   * PUT of any other length — a route's `maxFileSize`, checked against the
   * declared size, then holds for the bytes that arrive. The client does not
   * send it as a header: the browser sets `Content-Length` from the body.
   */
  contentLength?: number;
  /** URL expiration time in seconds (default: 3600 = 1 hour) */
  expiresIn?: number;
  /**
   * Custom metadata to store with the object. It comes back in
   * `requiredHeaders` as `x-amz-meta-*`, so whoever uploads can read it, and a
   * browser needs those headers allowed by the bucket's CORS rules.
   */
  metadata?: Record<string, string>;
}

/**
 * Result object returned from presigned URL generation.
 * Contains the URL and metadata needed for uploading files.
 *
 * @interface PresignedUrlResult
 *
 * @example
 * ```typescript
 * const result = await generatePresignedUploadUrl(config, {
 *   key: 'uploads/photo.jpg',
 *   contentType: 'image/jpeg',
 * });
 *
 * await fetch(result.url, {
 *   method: 'PUT',
 *   headers: result.requiredHeaders,
 *   body: file,
 * });
 * ```
 */
export interface PresignedUrlResult {
  /** The presigned URL for uploading the file */
  url: string;
  /** The S3 object key where the file will be stored */
  key: string;
  /**
   * Headers the client must include in the PUT request.
   *
   * Signed headers (e.g. `x-amz-acl`) are part of the AWS signature and must
   * be sent with exact values. Unsigned headers (`Content-Type`, `x-amz-meta-*`)
   * are passed through by S3 without signature verification.
   *
   * @example
   * ```typescript
   * await fetch(result.url, {
   *   method: 'PUT',
   *   headers: result.requiredHeaders,
   *   body: file,
   * });
   * ```
   */
  requiredHeaders?: Record<string, string>;
}

/**
 * Options for a presigned download URL.
 *
 * `disposition`, `filename` and `contentType` become the signed
 * `response-content-disposition` / `response-content-type` query parameters;
 * the provider sends them back as the response headers, so a private file can
 * be served with a chosen download name without proxying it.
 */
export interface PresignedDownloadOptions {
  /** URL lifetime in seconds. Default: 3600. */
  expiresIn?: number;
  /**
   * `"attachment"` makes the browser save the file, `"inline"` displays it.
   * Defaults to `"attachment"` when `filename` is given.
   */
  disposition?: ContentDispositionType;
  /** Name to save the file as. Any Unicode; encoded per RFC 6266/5987. */
  filename?: string;
  /** Overrides the `Content-Type` the provider responds with. */
  contentType?: string;
}

/** Shared by presigned URLs and {@link getObjectResponse}. */
function dispositionFor(options: {
  disposition?: ContentDispositionType;
  filename?: string;
}): string | undefined {
  if (!options.disposition && !options.filename) return undefined;
  return contentDisposition(
    options.disposition ?? "attachment",
    options.filename,
  );
}

/**
 * Generates a presigned URL for downloading/viewing a file from S3.
 *
 * The URL is always signed against the provider's S3 API endpoint, never a
 * configured `customDomain` — the same rule `generatePresignedUploadUrl`
 * follows, and for the same reason: a custom domain is a read-only CDN front
 * that does not serve the S3 API. Cloudflare states this explicitly —
 * "Presigned URLs work with the S3 API domain and cannot be used with custom
 * domains" (https://developers.cloudflare.com/r2/api/s3/presigned-urls/).
 *
 * `host` is part of the SigV4 canonical request, so the host cannot be
 * swapped after signing. Signing against the custom domain also left the
 * credential scope without a service (`.../us-east-1//aws4_request`), because
 * aws4fetch infers the service from the hostname and a CDN host is not
 * inferable.
 *
 * If your bucket is public, prefer `getFileUrl()`, which returns the clean
 * custom-domain URL and keeps CDN caching intact.
 *
 * @param options - Lifetime in seconds, or {@link PresignedDownloadOptions}.
 */
export async function generatePresignedDownloadUrl(
  uploadConfig: UploadConfig,
  key: string,
  options: number | PresignedDownloadOptions = {},
): Promise<string> {
  const config = resolveTarget(uploadConfig.provider);
  const {
    expiresIn = 3600,
    contentType,
    ...disposition
  } = typeof options === "number" ? { expiresIn: options } : options;

  // Response overrides are query parameters, so they are signed with the URL:
  // nobody can swap the filename or type on a URL you hand out.
  const query: Record<string, string> = {};
  const dispositionHeader = dispositionFor(disposition);
  if (dispositionHeader) {
    query["response-content-disposition"] = dispositionHeader;
  }
  if (contentType) {
    query["response-content-type"] = contentType;
  }

  try {
    const signedUrl = await presignApiRequest(uploadConfig, {
      key,
      method: "GET",
      expiresIn,
      query,
    });

    if (config.debug) {
      logger.presignedUrl(key, {
        signedUrl,
        expiresIn,
      });
    }

    return signedUrl;
  } catch (error) {
    logger.error("Failed to generate presigned download URL", error, {
      operation: "generate-presigned-download-url",
      key,
    });
    throw createS3Error(
      `Failed to generate presigned download URL: ${
        error instanceof Error ? error.message : "Unknown error"
      }`,
      {
        operation: "generate-presigned-download-url",
        key,
        originalError: error instanceof Error ? error : undefined,
      },
    );
  }
}

/**
 * Generates a presigned URL for uploading a file to S3
 */
/**
 * Generates a presigned URL for uploading a single file to S3.
 * This allows clients to upload files directly without exposing AWS credentials.
 *
 * @param uploadConfig - Upload configuration containing provider settings
 * @param options - Presigned URL generation options
 * @returns Promise resolving to presigned URL result
 * @throws {Error} If URL generation fails
 *
 * @example Basic Usage
 * ```typescript
 * const result = await generatePresignedUploadUrl(config, {
 *   key: 'uploads/image.jpg',
 *   contentType: 'image/jpeg',
 *   expiresIn: 3600, // 1 hour
 * });
 *
 * // Client can now upload directly
 * const response = await fetch(result.url, {
 *   method: 'PUT',
 *   headers: { 'Content-Type': 'image/jpeg' },
 *   body: file,
 * });
 * ```
 *
 * @example With Metadata
 * ```typescript
 * const result = await generatePresignedUploadUrl(config, {
 *   key: 'documents/report.pdf',
 *   contentType: 'application/pdf',
 *   metadata: {
 *     userId: '123',
 *     department: 'marketing',
 *     confidential: 'true',
 *   },
 * });
 * ```
 *
 */
/**
 * Prepares headers for a direct server-side S3 upload (PUT via aws4fetch).
 * All headers are set directly on the request — no signature split needed.
 *
 * @internal
 */
function prepareS3UploadHeaders(
  uploadConfig: UploadConfig,
  options: Omit<UploadFileOptions, "onProgress">,
): Record<string, string> {
  const headers: Record<string, string> = {};
  const { supportsAcl, acl: providerAcl } = toStorageTarget(
    uploadConfig.provider,
  );

  if (options.contentType) {
    headers["Content-Type"] = options.contentType;
  }

  if (options.cacheControl) {
    headers["Cache-Control"] = options.cacheControl;
  }

  // Providers without per-object ACLs answer x-amz-acl with 400/501; they
  // use bucket-level access settings instead.
  const acl = uploadConfig.defaults?.acl ?? providerAcl;
  if (acl && supportsAcl) {
    headers["x-amz-acl"] = acl;
  }

  if (options.metadata) {
    for (const [key, value] of Object.entries(options.metadata)) {
      headers[`x-amz-meta-${key}`] = value;
    }
  }

  return headers;
}

/**
 * Prepares headers for a presigned PUT upload, split into two groups:
 *
 * - `signed`: included in the AWS Signature V4 (`X-Amz-SignedHeaders`).
 *   The client MUST send these with exact values or S3 rejects the request.
 *   `x-amz-acl` and `x-amz-meta-*` go here: S3 refuses a presigned request
 *   that carries an `x-amz-*` header its signature does not cover.
 *
 * - `unsigned`: the client should send these, but AWS does not verify them
 *   against the signature. `Content-Type` goes here.
 *
 * @internal
 */
function preparePresignHeaders(
  uploadConfig: UploadConfig,
  options: {
    contentType?: string;
    metadata?: Record<string, string>;
  },
): { signed: Record<string, string>; unsigned: Record<string, string> } {
  const { supportsAcl, acl: providerAcl } = toStorageTarget(
    uploadConfig.provider,
  );
  const signed: Record<string, string> = {};
  const unsigned: Record<string, string> = {};

  // ACL must be signed — AWS SigV4 will not apply it unless it is in SignedHeaders
  const acl = uploadConfig.defaults?.acl ?? providerAcl;
  if (acl && supportsAcl) {
    signed["x-amz-acl"] = acl;
  }

  // The router never passes metadata: what middleware returned would reach the
  // browser in these headers (#189).
  for (const [name, value] of Object.entries(options.metadata ?? {})) {
    signed[`x-amz-meta-${name.toLowerCase()}`] = value;
  }

  // Content-Type goes unsigned — S3 stores it without signature verification.
  if (options.contentType) {
    unsigned["Content-Type"] = options.contentType;
  }

  return { signed, unsigned };
}

/**
 * Builds the S3 **API** URL for a key, using this config's endpoint style.
 *
 * Exposed so the multipart operations construct URLs identically to every
 * other signed request — a second implementation would drift on path-style vs
 * virtual-hosted and produce signatures over the wrong host.
 *
 * @internal
 */
export function buildApiUrlFor(
  key: string,
  uploadConfig: UploadConfig,
): string {
  return buildApiUrl(key, resolveTarget(uploadConfig.provider));
}

export async function generatePresignedUploadUrl(
  uploadConfig: UploadConfig,
  options: PresignedUrlOptions,
): Promise<PresignedUrlResult> {
  const config = resolveTarget(uploadConfig.provider);
  const expiresIn = options.expiresIn ?? 3600; // 1 hour default

  try {
    // Split headers into signed (ACL, metadata) and unsigned (Content-Type).
    // Only signed headers appear in X-Amz-SignedHeaders — unsigned headers are sent
    // by the client but not verified against the signature.
    const { signed, unsigned } = preparePresignHeaders(uploadConfig, options);

    // The length is signed too, but not handed to the client: the browser
    // derives Content-Length from the body and will not let script set it.
    const signedUrl = await presignApiRequest(uploadConfig, {
      key: options.key,
      method: "PUT",
      expiresIn,
      headers:
        options.contentLength === undefined
          ? signed
          : { ...signed, "content-length": String(options.contentLength) },
    });

    // Merge signed + unsigned so the client has a single flat map to apply.
    const requiredHeaders = { ...signed, ...unsigned };

    if (config.debug) {
      logger.presignedUrl(options.key, {
        signedUrl,
        signedHeaders: signed,
        unsignedHeaders: unsigned,
        config: {
          region: config.region,
          endpoint: config.endpoint,
          bucket: config.bucket,
          forcePathStyle: config.forcePathStyle,
        },
      });
    }

    return {
      url: signedUrl,
      key: options.key,
      requiredHeaders:
        Object.keys(requiredHeaders).length > 0 ? requiredHeaders : undefined,
    };
  } catch (error) {
    logger.error("Failed to generate presigned URL", error, {
      operation: "generate-presigned-upload-url",
      key: options.key,
    });
    throw createS3Error(
      `Failed to generate presigned URL: ${
        error instanceof Error ? error.message : "Unknown error"
      }`,
      {
        operation: "generate-presigned-upload-url",
        key: options.key,
        originalError: error instanceof Error ? error : undefined,
      },
    );
  }
}

/**
 * Generates multiple presigned URLs for batch uploads
 */
export async function generatePresignedUploadUrls(
  uploadConfig: UploadConfig,
  requests: PresignedUrlOptions[],
): Promise<PresignedUrlResult[]> {
  const results = await Promise.allSettled(
    requests.map((options) =>
      generatePresignedUploadUrl(uploadConfig, options),
    ),
  );

  const successfulResults: PresignedUrlResult[] = [];
  const errors: string[] = [];

  results.forEach((result, index) => {
    if (result.status === "fulfilled") {
      successfulResults.push(result.value);
    } else {
      errors.push(`File ${index}: ${result.reason.message}`);
    }
  });

  if (errors.length > 0) {
    throw new Error(
      `Failed to generate some presigned URLs: ${errors.join(", ")}`,
    );
  }

  return successfulResults;
}

// ========================================
// File Operations
// ========================================

/**
 * Turns a refused storage request into a typed {@link UploadError}.
 *
 * 403 is never read as "missing". S3 and R2 answer 403 rather than 404 for an
 * object that does not exist when the credential lacks `s3:ListBucket` — so a
 * 403 may well mean "missing", but it may equally mean the credential cannot
 * read the bucket at all, and reporting `false`/`null` would hide that.
 *
 * Without a `key` the request was for the bucket itself.
 *
 * @internal
 */
async function storageError(
  response: Response,
  operation: string,
  key?: string,
): Promise<UploadError> {
  // HEAD responses have no body; others carry the provider's XML <Code>.
  const body = await response.text().catch(() => "");
  const meta = {
    key,
    operation,
    status: response.status,
    providerCode: extractXmlValue(body, "Code") ?? undefined,
  };

  if (key === undefined) {
    const said = [response.status, meta.providerCode].filter(Boolean).join(" ");
    if (response.status === 404) {
      return new UploadError(
        "NOT_FOUND",
        `The bucket does not exist (${said})`,
        {
          meta,
        },
      );
    }
    if (response.status === 401 || response.status === 403) {
      return new UploadError(
        "STORAGE_ACCESS_DENIED",
        meta.providerCode && meta.providerCode !== "AccessDenied"
          ? `Storage denied ${operation} (${said}): check the access key, secret key and region.`
          : `Storage denied ${operation} (${said}): the credential is not allowed to do this on the bucket. Listing needs s3:ListBucket, deleting s3:DeleteObject.`,
        { meta },
      );
    }
  }
  if (response.status === 404) {
    return new UploadError("NOT_FOUND", `No object at "${key}"`, { meta });
  }
  if (response.status === 403) {
    return new UploadError(
      "STORAGE_ACCESS_DENIED",
      `Storage denied ${operation} "${key}" (403). If the object may not exist: ` +
        `S3 and R2 answer 403 instead of 404 for a missing object when the ` +
        `credential lacks s3:ListBucket on the bucket — grant it to get a 404.`,
      { meta },
    );
  }
  return new UploadError(
    "STORAGE_UNAVAILABLE",
    `Storage ${operation}${key === undefined ? "" : ` "${key}"`} failed: ${response.status} ${response.statusText}`,
    // A 4xx will fail the same way again; only server-side failures are retried.
    { meta, retryable: response.status >= 500 || response.status === 429 },
  );
}

/**
 * HEADs an object: the response when it exists, `null` for 404, and a typed
 * error for anything else (see {@link storageError} for why 403 throws).
 *
 * Every existence and metadata check goes through here.
 *
 * @internal
 */
async function headObject(
  uploadConfig: UploadConfig,
  key: string,
): Promise<Response | null> {
  const awsClient = createS3Client(uploadConfig);
  const config = resolveTarget(uploadConfig.provider);

  const response = await awsClient.fetch(buildApiUrl(key, config), {
    method: "HEAD",
  });

  if (response.status === 404) return null;
  if (!response.ok) throw await storageError(response, "HEAD", key);
  return response;
}

/** The facts S3 reports about an object in its HEAD/GET response headers. */
function readObjectHeaders(headers: Headers) {
  const lastModified = headers.get("last-modified");
  return {
    size: parseInt(headers.get("content-length") || "0"),
    contentType: headers.get("content-type") || "application/octet-stream",
    etag: headers.get("etag")?.replace(/"/g, "") || "",
    lastModified: lastModified ? new Date(lastModified) : new Date(),
  };
}

/**
 * Checks whether an object exists.
 *
 * @returns `true` if it exists, `false` if the provider answers 404.
 * @throws {UploadError} `STORAGE_ACCESS_DENIED` on 403 — see {@link storageError}.
 */
export async function checkFileExists(
  uploadConfig: UploadConfig,
  key: string,
): Promise<boolean> {
  return (await headObject(uploadConfig, key)) !== null;
}

/**
 * Gets the public URL for a file
 */
export function getFileUrl(uploadConfig: UploadConfig, key: string): string {
  const config = resolveTarget(uploadConfig.provider);
  return buildCdnUrl(key, config);
}

// ========================================
// Reading Objects
// ========================================

/** An object read from storage, with the body as a stream. */
export interface StoredObject {
  /** The object's bytes. Read it once — it is a stream, not a buffer. */
  body: ReadableStream<Uint8Array>;
  /** Size in bytes, as stored. */
  size: number;
  contentType: string;
  /** Without the surrounding quotes, matching {@link FileInfo.etag}. */
  etag: string;
  lastModified: Date;
}

/** Headers for {@link getObjectResponse}. */
export interface DownloadResponseOptions {
  /** Defaults to `"attachment"` when `filename` is given; omitted otherwise. */
  disposition?: ContentDispositionType;
  /** Name to save the file as. Any Unicode; encoded per RFC 6266/5987. */
  filename?: string;
  /** `Cache-Control` for the response, e.g. `"private, max-age=300"`. */
  cacheControl?: string;
}

/** Signed GET of an object; a typed error unless the provider answers 2xx. */
async function fetchObject(
  uploadConfig: UploadConfig,
  key: string,
): Promise<Response> {
  const awsClient = createS3Client(uploadConfig);
  const config = resolveTarget(uploadConfig.provider);

  const response = await awsClient.fetch(buildApiUrl(key, config), {
    method: "GET",
  });
  if (!response.ok) throw await storageError(response, "GET", key);
  return response;
}

/**
 * Reads an object as a stream.
 *
 * @throws {UploadError} `NOT_FOUND` when there is no object at `key`.
 */
export async function getObject(
  uploadConfig: UploadConfig,
  key: string,
): Promise<StoredObject> {
  const response = await fetchObject(uploadConfig, key);
  return {
    // A successful GET always has a body; an empty object is an empty stream.
    body: response.body ?? new Response(new Uint8Array()).body!,
    ...readObjectHeaders(response.headers),
  };
}

/** Reads a whole object into memory. */
export async function getObjectBytes(
  uploadConfig: UploadConfig,
  key: string,
): Promise<Uint8Array> {
  const response = await fetchObject(uploadConfig, key);
  return new Uint8Array(await response.arrayBuffer());
}

/** Reads a whole object as UTF-8 text. */
export async function getObjectText(
  uploadConfig: UploadConfig,
  key: string,
): Promise<string> {
  const response = await fetchObject(uploadConfig, key);
  return response.text();
}

/**
 * Streams an object as a web `Response`, ready to return from a route handler.
 *
 * For when the file must pass through your server (an auth check per request,
 * a stable URL that never expires). When it need not, redirect to
 * {@link generatePresignedDownloadUrl} with the same `filename` instead — the
 * bytes then never touch your server.
 */
export async function getObjectResponse(
  uploadConfig: UploadConfig,
  key: string,
  options: DownloadResponseOptions = {},
): Promise<Response> {
  const upstream = await fetchObject(uploadConfig, key);
  const headers = new Headers();

  // An object stored with Content-Encoding (e.g. pre-gzipped) is decoded by
  // fetch, so the stored Content-Length no longer describes the body we send.
  const forwarded = upstream.headers.has("content-encoding")
    ? ["content-type", "etag", "last-modified"]
    : ["content-type", "content-length", "etag", "last-modified"];
  for (const name of forwarded) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }

  const disposition = dispositionFor(options);
  if (disposition) headers.set("content-disposition", disposition);
  if (options.cacheControl) headers.set("cache-control", options.cacheControl);

  return new Response(upstream.body, { status: 200, headers });
}

// ========================================
// Copying Objects
// ========================================

export interface CopyFileOptions {
  /**
   * Replaces the copy's custom metadata. Without it, the source's metadata is
   * copied unchanged.
   */
  metadata?: Record<string, string>;
}

/**
 * Headers S3 keeps with an object that `x-amz-metadata-directive: REPLACE`
 * would otherwise reset. Carried over from the source so replacing custom
 * metadata does not also turn a PDF into `binary/octet-stream`.
 */
const PRESERVED_ON_REPLACE = [
  "content-type",
  "cache-control",
  "content-disposition",
  "content-encoding",
  "content-language",
  "expires",
];

/**
 * Copies an object within the bucket, server-side (S3 CopyObject).
 *
 * @throws {UploadError} `NOT_FOUND` when there is no object at `from`.
 */
export async function copyFile(
  uploadConfig: UploadConfig,
  from: string,
  to: string,
  options: CopyFileOptions = {},
): Promise<void> {
  const awsClient = createS3Client(uploadConfig);
  const config = resolveTarget(uploadConfig.provider);

  // ACL as for any server-side write; Content-Type is added below if needed.
  const headers = prepareS3UploadHeaders(uploadConfig, {
    metadata: options.metadata,
  });

  // The source is read as a URL path, so the key is percent-encoded — one
  // segment at a time, keeping "/" as the separator. An unencoded "+" or
  // space names a different key.
  headers["x-amz-copy-source"] = `/${config.bucket}/${from
    .split("/")
    .map(encodeRfc3986)
    .join("/")}`;

  if (options.metadata) {
    headers["x-amz-metadata-directive"] = "REPLACE";
    const source = await headObject(uploadConfig, from);
    if (!source) {
      throw new UploadError("NOT_FOUND", `No object at "${from}"`, {
        meta: { key: from, operation: "COPY", status: 404 },
      });
    }
    for (const name of PRESERVED_ON_REPLACE) {
      const value = source.headers.get(name);
      if (value) headers[name] = value;
    }
  }

  const response = await awsClient.fetch(buildApiUrl(to, config), {
    method: "PUT",
    headers,
  });
  if (!response.ok) throw await storageError(response, "COPY", from);

  // S3 may fail a copy after it has already sent 200 OK; the error is then
  // the response body. Treating the status as the result would report a copy
  // that never happened.
  const body = await response.text();
  if (body.includes("<Error>")) {
    throw new UploadError(
      "STORAGE_UNAVAILABLE",
      `Copy "${from}" → "${to}" failed: ${
        extractXmlValue(body, "Message") ?? "storage reported an error"
      }`,
      {
        meta: {
          key: from,
          to,
          operation: "COPY",
          providerCode: extractXmlValue(body, "Code") ?? undefined,
        },
      },
    );
  }

  if (config.debug) {
    logger.fileOperation("copy-success", `${from} -> ${to}`);
  }
}

/**
 * Moves an object: {@link copyFile} then {@link deleteFile}.
 *
 * Not atomic — S3 has no rename. If the delete fails, both keys exist and the
 * error is thrown; if the copy fails, nothing was deleted.
 */
export async function moveFile(
  uploadConfig: UploadConfig,
  from: string,
  to: string,
): Promise<void> {
  await copyFile(uploadConfig, from, to);
  await deleteFile(uploadConfig, from);
}

// ========================================
// File Key Generation
// ========================================

export interface FileKeyOptions {
  originalName: string;
  prefix?: string;
  preserveExtension?: boolean;
}

/**
 * Generates a simple file key for S3 storage
 *
 * By default, returns just the sanitized filename with no automatic paths.
 * Only adds a prefix if explicitly provided.
 *
 * For custom path structures (timestamps, random IDs, metadata-based paths),
 * use the `generateKey` function in your upload configuration instead.
 *
 * @example Basic usage (just filename)
 * ```typescript
 * generateFileKey(config, { originalName: "photo.jpg" })
 * // Returns: "photo.jpg"
 * ```
 *
 * @example With prefix
 * ```typescript
 * generateFileKey(config, { originalName: "photo.jpg", prefix: "images" })
 * // Returns: "images/photo.jpg"
 * ```
 */
export function generateFileKey(
  uploadConfig: UploadConfig,
  options: FileKeyOptions,
): string {
  const { originalName, prefix, preserveExtension = true } = options;

  // Validate input
  if (!originalName || typeof originalName !== "string") {
    throw new Error("originalName must be a non-empty string");
  }

  const filename = sanitizeFilename(originalName, { preserveExtension });

  // If prefix is provided, return prefix/filename, otherwise just filename
  return prefix ? `${prefix}/${filename}` : filename;
}

// ========================================
// Upload Progress Tracking
// ========================================

export interface UploadProgress {
  loaded: number;
  total: number;
  percentage: number;
  key: string;
  // Overall progress tracking across all files
  progress?: number; // 0-100 percentage across all files
  uploadSpeed?: number; // bytes per second across all files
  eta?: number; // seconds remaining for all files
}

export type ProgressCallback = (progress: UploadProgress) => void;

/** Options for a server-side upload ({@link uploadFileToS3}). */
export interface UploadFileOptions {
  /** Stored as the object's `Content-Type` and served back with it. */
  contentType?: string;
  /** Custom metadata, stored as `x-amz-meta-*` headers. */
  metadata?: Record<string, string>;
  /** Stored as the object's `Cache-Control` and served back with it. */
  cacheControl?: string;
  /** Called at the start and end of the upload. */
  onProgress?: ProgressCallback;
}

/**
 * Uploads a file directly to S3 with progress tracking
 * Note: This is for server-side uploads. Client-side uploads use presigned URLs.
 */
export async function uploadFileToS3(
  uploadConfig: UploadConfig,
  file: File | Buffer,
  key: string,
  options: UploadFileOptions = {},
): Promise<string> {
  const awsClient = createS3Client(uploadConfig);
  const config = resolveTarget(uploadConfig.provider);

  try {
    const s3Url = buildApiUrl(key, config);

    // Prepare headers
    const headers = prepareS3UploadHeaders(uploadConfig, options);

    // Convert File or Buffer to ArrayBuffer for fetch API
    // ArrayBuffer is part of BufferSource which is accepted by BodyInit
    let body: ArrayBuffer;
    let totalBytes: number;

    if (file instanceof File) {
      // Convert File to ArrayBuffer
      body = await file.arrayBuffer();
      totalBytes = body.byteLength;
    } else {
      // Convert Buffer to ArrayBuffer
      // Extract the underlying ArrayBuffer from Node.js Buffer
      // This handles both ArrayBuffer and SharedArrayBuffer backing
      const uint8 = new Uint8Array(file);
      body = uint8.buffer.slice(
        uint8.byteOffset,
        uint8.byteOffset + uint8.byteLength,
      );
      totalBytes = file.byteLength;
    }

    // Set Content-Length header (required by many S3-compatible services)
    headers["Content-Length"] = totalBytes.toString();

    // Report upload start
    if (options.onProgress) {
      options.onProgress({
        loaded: 0,
        total: totalBytes,
        percentage: 0,
        key,
      });
    }

    const startTime = Date.now();
    const response = await awsClient.fetch(s3Url, {
      method: "PUT",
      headers,
      body,
    });

    if (!response.ok) {
      throw new Error(
        `Upload failed: ${response.status} ${response.statusText}`,
      );
    }

    // Report upload completion
    if (options.onProgress) {
      const elapsed = (Date.now() - startTime) / 1000;
      const uploadSpeed = totalBytes / elapsed;

      options.onProgress({
        loaded: totalBytes,
        total: totalBytes,
        percentage: 100,
        key,
        uploadSpeed,
        eta: 0,
      });
    }

    if (config.debug) {
      logger.fileOperation("upload-success", key);
    }

    return getFileUrl(uploadConfig, key);
  } catch (error) {
    console.error("Failed to upload file:", error);
    throw new Error(
      `Failed to upload file: ${
        error instanceof Error ? error.message : "Unknown error"
      }`,
      { cause: error },
    );
  }
}

// ========================================
// Validation Helpers
// ========================================

/**
 * Asks the provider for one key of the bucket, which proves the endpoint, the
 * bucket, the credentials and the right to list.
 *
 * A credential that may only read and write objects fails with
 * `STORAGE_ACCESS_DENIED`, although uploads with it work.
 */
export async function validateS3Connection(
  uploadConfig: UploadConfig,
): Promise<{
  success: boolean;
  error?: string;
  code?: UploadErrorCode;
}> {
  try {
    await listObjects(uploadConfig, { "max-keys": "1" });
    return { success: true };
  } catch (error) {
    const { code, message } = toUploadError(error, "STORAGE_UNAVAILABLE");
    return { success: false, error: message, code };
  }
}

// ========================================
// List Operations
// ========================================

export interface ListFilesOptions {
  prefix?: string;
  /** Most files to return. @default 1000 */
  maxFiles?: number;
  /**
   * Also read each file's `contentType` and custom `metadata`. S3 leaves them
   * out of listings, so this costs one extra request per file.
   *
   * @default false
   */
  includeMetadata?: boolean;
  sortBy?: "key" | "size" | "modified";
  sortOrder?: "asc" | "desc";
}

export interface PaginatedListOptions extends ListFilesOptions {
  /** Files per page. S3 returns at most 1000. @default 100 */
  pageSize?: number;
  /** Where the previous page ended. */
  continuationToken?: string;
}

export interface FileInfo {
  key: string;
  url: string; // Public URL
  size: number; // Bytes
  contentType: string;
  lastModified: Date;
  etag: string;
  metadata?: Record<string, string>; // Custom metadata
}

/**
 * A file in a listing. `contentType` and `metadata` are only there when the
 * listing was asked for them with `includeMetadata`.
 */
export type ListedFile = Omit<FileInfo, "contentType"> & {
  contentType?: string;
};

export interface ListFilesResult {
  files: ListedFile[];
  continuationToken?: string; // For pagination
  isTruncated: boolean;
  totalCount?: number;
}

/** The most keys S3 returns for one request, whatever is asked for. */
const MAX_KEYS = 1000;

/** One ListObjectsV2 request. Every listing goes through here. */
async function listObjects(
  uploadConfig: UploadConfig,
  query: Record<string, string | undefined>,
): Promise<{ xml: string; nextToken?: string }> {
  const url = new URL(bucketApiUrl(resolveTarget(uploadConfig.provider)));
  url.searchParams.set("list-type", "2");
  for (const [name, value] of Object.entries(query)) {
    if (value) url.searchParams.set(name, value);
  }

  const response = await createS3Client(uploadConfig).fetch(url.toString(), {
    method: "GET",
  });
  if (!response.ok) throw await storageError(response, "LIST");

  const xml = await response.text();
  return {
    xml,
    nextToken:
      extractXmlValue(xml, "IsTruncated") === "true"
        ? (extractXmlValue(xml, "NextContinuationToken") ?? undefined)
        : undefined,
  };
}

/** Every file under a prefix, page by page, in the provider's order. */
async function* walkFiles(
  uploadConfig: UploadConfig,
  prefix: string | undefined,
  limit = Infinity,
): AsyncGenerator<ListedFile[]> {
  let token: string | undefined;
  let left = limit;
  do {
    const { xml, nextToken } = await listObjects(uploadConfig, {
      prefix,
      "max-keys": String(Math.min(left, MAX_KEYS)),
      "continuation-token": token,
    });
    const files = parseListObjectsResponse(xml, uploadConfig);
    yield files;
    left -= files.length;
    token = nextToken;
  } while (token && left > 0);
}

/** Every file under a prefix that `keep` accepts. */
async function filterFiles(
  uploadConfig: UploadConfig,
  prefix: string | undefined,
  keep: (file: ListedFile) => boolean,
): Promise<ListedFile[]> {
  const kept: ListedFile[] = [];
  for await (const page of walkFiles(uploadConfig, prefix)) {
    kept.push(...page.filter(keep));
  }
  return kept;
}

/** Adds what a listing leaves out, a few requests at a time. */
async function withMetadata(
  uploadConfig: UploadConfig,
  files: ListedFile[],
): Promise<ListedFile[]> {
  const CONCURRENCY = 16;
  const detailed = [...files];
  for (let start = 0; start < files.length; start += CONCURRENCY) {
    const batch = files.slice(start, start + CONCURRENCY);
    await Promise.all(
      batch.map(async (file, offset) => {
        const response = await headObject(uploadConfig, file.key);
        // Deleted since it was listed: leave what the listing said.
        if (!response) return;
        const { contentType, metadata } = toFileInfo(
          uploadConfig,
          file.key,
          response.headers,
        );
        detailed[start + offset] = { ...file, contentType, metadata };
      }),
    );
  }
  return detailed;
}

/**
 * Lists up to `maxFiles` files, making as many requests as that takes.
 *
 * With `sortBy`, the files that were found are sorted; the limit still counts
 * in key order, because S3 can't list in any other.
 */
export async function listFiles(
  uploadConfig: UploadConfig,
  options: ListFilesOptions = {},
): Promise<ListedFile[]> {
  const {
    prefix,
    maxFiles = 1000,
    sortBy = "key",
    sortOrder = "asc",
  } = options;
  if (maxFiles <= 0) return [];

  const files: ListedFile[] = [];
  for await (const page of walkFiles(uploadConfig, prefix, maxFiles)) {
    files.push(...page);
  }
  const sorted = sortFiles(files.slice(0, maxFiles), sortBy, sortOrder);
  return options.includeMetadata ? withMetadata(uploadConfig, sorted) : sorted;
}

/**
 * Lists one page of files. Pass the returned `continuationToken` to get the
 * next one.
 */
export async function listFilesPaginated(
  uploadConfig: UploadConfig,
  options: PaginatedListOptions = {},
): Promise<ListFilesResult> {
  const {
    prefix,
    pageSize = 100,
    maxFiles = MAX_KEYS,
    sortBy = "key",
    sortOrder = "asc",
    continuationToken,
  } = options;

  const { xml, nextToken } = await listObjects(uploadConfig, {
    prefix,
    "max-keys": String(Math.min(pageSize, maxFiles, MAX_KEYS)),
    "continuation-token": continuationToken,
  });
  const files = sortFiles(
    parseListObjectsResponse(xml, uploadConfig),
    sortBy,
    sortOrder,
  );

  return {
    files: options.includeMetadata
      ? await withMetadata(uploadConfig, files)
      : files,
    continuationToken: nextToken,
    isTruncated: nextToken !== undefined,
    totalCount: files.length,
  };
}

/**
 * Lists files with a specific prefix (directory-like listing)
 */
export async function listFilesWithPrefix(
  uploadConfig: UploadConfig,
  prefix: string,
  options: ListFilesOptions = {},
): Promise<ListedFile[]> {
  return listFiles(uploadConfig, { ...options, prefix });
}

/**
 * Every file with an extension, under an optional prefix.
 *
 * S3 can only filter by prefix, so this reads the whole listing: one request
 * per 1000 files under the prefix.
 */
export async function listFilesByExtension(
  uploadConfig: UploadConfig,
  extension: string,
  prefix?: string,
): Promise<ListedFile[]> {
  const ext = extension.startsWith(".") ? extension : `.${extension}`;
  return filterFiles(uploadConfig, prefix, (file) => file.key.endsWith(ext));
}

/** Every file within a size range. Reads the whole listing under `prefix`. */
export async function listFilesBySize(
  uploadConfig: UploadConfig,
  minSize = 0,
  maxSize = Infinity,
  prefix?: string,
): Promise<ListedFile[]> {
  return filterFiles(
    uploadConfig,
    prefix,
    (file) => file.size >= minSize && file.size <= maxSize,
  );
}

/** Every file within a date range. Reads the whole listing under `prefix`. */
export async function listFilesByDate(
  uploadConfig: UploadConfig,
  fromDate?: Date,
  toDate?: Date,
  prefix?: string,
): Promise<ListedFile[]> {
  return filterFiles(
    uploadConfig,
    prefix,
    (file) =>
      (!fromDate || file.lastModified >= fromDate) &&
      (!toDate || file.lastModified <= toDate),
  );
}

/**
 * Lists directories (common prefixes) under a given prefix
 */
export async function listDirectories(
  uploadConfig: UploadConfig,
  prefix: string = "",
): Promise<string[]> {
  const directories: string[] = [];
  let token: string | undefined;
  do {
    const { xml, nextToken } = await listObjects(uploadConfig, {
      delimiter: "/",
      prefix: prefix && !prefix.endsWith("/") ? `${prefix}/` : prefix,
      "continuation-token": token,
    });
    directories.push(...parseCommonPrefixes(xml));
    token = nextToken;
  } while (token);
  return directories;
}

/**
 * Generator function for paginated file listing (handles large datasets efficiently)
 */
export async function* listFilesPaginatedGenerator(
  uploadConfig: UploadConfig,
  options: PaginatedListOptions = {},
): AsyncGenerator<ListedFile[]> {
  let continuationToken: string | undefined = options.continuationToken;
  let hasMore = true;

  while (hasMore) {
    const result = await listFilesPaginated(uploadConfig, {
      ...options,
      continuationToken,
    });

    yield result.files;

    hasMore = result.isTruncated;
    continuationToken = result.continuationToken;
  }
}

// ========================================
// Metadata Operations
// ========================================

export interface FileInfoResult {
  key: string;
  info: FileInfo | null;
  error?: string;
}

export interface FileValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  info: FileInfo;
}

export interface ValidationRules {
  maxSize?: number;
  minSize?: number;
  allowedTypes?: string[];
  requiredExtensions?: string[];
  customValidators?: ((info: FileInfo) => boolean | string)[];
}

/**
 * Gets detailed information about a file.
 *
 * @throws {UploadError} `NOT_FOUND` when there is no object at `key`.
 */
export async function getFileInfo(
  uploadConfig: UploadConfig,
  key: string,
): Promise<FileInfo> {
  const response = await headObject(uploadConfig, key);
  if (!response) {
    throw new UploadError("NOT_FOUND", `No object at "${key}"`, {
      meta: { key, operation: "HEAD", status: 404 },
    });
  }
  return toFileInfo(uploadConfig, key, response.headers);
}

function toFileInfo(
  uploadConfig: UploadConfig,
  key: string,
  headers: Headers,
): FileInfo {
  // Custom metadata arrives as x-amz-meta-* headers.
  const metadata: Record<string, string> = {};
  headers.forEach((value, name) => {
    if (name.startsWith("x-amz-meta-")) {
      metadata[name.substring("x-amz-meta-".length)] = value;
    }
  });

  return {
    key,
    url: getFileUrl(uploadConfig, key),
    ...readObjectHeaders(headers),
    metadata,
  };
}

/**
 * Gets information for multiple files in parallel
 */
export async function getFilesInfo(
  uploadConfig: UploadConfig,
  keys: string[],
): Promise<FileInfoResult[]> {
  const results = await Promise.allSettled(
    keys.map(async (key) => {
      try {
        const info = await getFileInfo(uploadConfig, key);
        return { key, info };
      } catch (error) {
        return {
          key,
          info: null,
          error: error instanceof Error ? error.message : "Unknown error",
        };
      }
    }),
  );

  return results.map((result, index) => {
    if (result.status === "fulfilled") {
      return result.value;
    } else {
      return {
        key: keys[index],
        info: null,
        error:
          result.reason instanceof Error
            ? result.reason.message
            : "Unknown error",
      };
    }
  });
}

/**
 * Gets the size of a file
 */
export async function getFileSize(
  uploadConfig: UploadConfig,
  key: string,
): Promise<number> {
  const info = await getFileInfo(uploadConfig, key);
  return info.size;
}

/**
 * Gets the content type of a file
 */
export async function getFileContentType(
  uploadConfig: UploadConfig,
  key: string,
): Promise<string> {
  const info = await getFileInfo(uploadConfig, key);
  return info.contentType;
}

/**
 * Gets the last modified date of a file
 */
export async function getFileLastModified(
  uploadConfig: UploadConfig,
  key: string,
): Promise<Date> {
  const info = await getFileInfo(uploadConfig, key);
  return info.lastModified;
}

/**
 * Gets custom metadata for a file
 */
export async function getFileMetadata(
  uploadConfig: UploadConfig,
  key: string,
): Promise<Record<string, string>> {
  const info = await getFileInfo(uploadConfig, key);
  return info.metadata || {};
}

/**
 * Replaces the custom metadata of a file — a copy of the object onto itself
 * with new metadata, which is the only way S3 changes metadata.
 */
export async function setFileMetadata(
  uploadConfig: UploadConfig,
  key: string,
  metadata: Record<string, string>,
): Promise<void> {
  await copyFile(uploadConfig, key, key, { metadata });
}

/**
 * Returns a file's info, or `null` if there is no object at `key`.
 *
 * @throws {UploadError} `STORAGE_ACCESS_DENIED` on 403 — never `null`.
 */
export async function fileExistsWithInfo(
  uploadConfig: UploadConfig,
  key: string,
): Promise<FileInfo | null> {
  const response = await headObject(uploadConfig, key);
  return response ? toFileInfo(uploadConfig, key, response.headers) : null;
}

/**
 * Validates a file against given rules
 */
export async function validateFile(
  uploadConfig: UploadConfig,
  key: string,
  rules: ValidationRules,
): Promise<FileValidationResult> {
  try {
    const info = await getFileInfo(uploadConfig, key);
    const errors: string[] = [];
    const warnings: string[] = [];

    // Size validation
    if (rules.maxSize && info.size > rules.maxSize) {
      errors.push(`File size ${info.size} exceeds maximum ${rules.maxSize}`);
    }

    if (rules.minSize && info.size < rules.minSize) {
      errors.push(`File size ${info.size} is below minimum ${rules.minSize}`);
    }

    // Content type validation
    if (rules.allowedTypes && !rules.allowedTypes.includes(info.contentType)) {
      errors.push(
        `Content type ${info.contentType} not in allowed types: ${rules.allowedTypes.join(", ")}`,
      );
    }

    // Extension validation
    if (rules.requiredExtensions) {
      const extension = info.key.split(".").pop()?.toLowerCase();
      if (!extension || !rules.requiredExtensions.includes(extension)) {
        errors.push(
          `File extension .${extension} not in required extensions: ${rules.requiredExtensions.join(", ")}`,
        );
      }
    }

    // Custom validators
    if (rules.customValidators) {
      for (const validator of rules.customValidators) {
        const result = validator(info);
        if (result === false) {
          errors.push("Custom validation failed");
        } else if (typeof result === "string") {
          errors.push(result);
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      info,
    };
  } catch (error) {
    return {
      valid: false,
      errors: [
        `Failed to validate file: ${
          error instanceof Error ? error.message : "Unknown error"
        }`,
      ],
      warnings: [],
      info: {
        key,
        url: "",
        size: 0,
        contentType: "",
        lastModified: new Date(),
        etag: "",
      },
    };
  }
}

/**
 * Validates multiple files against given rules
 */
export async function validateFiles(
  uploadConfig: UploadConfig,
  keys: string[],
  rules: ValidationRules,
): Promise<FileValidationResult[]> {
  const results = await Promise.allSettled(
    keys.map((key) => validateFile(uploadConfig, key, rules)),
  );

  return results.map((result, index) => {
    if (result.status === "fulfilled") {
      return result.value;
    } else {
      return {
        valid: false,
        errors: [
          `Failed to validate: ${
            result.reason instanceof Error
              ? result.reason.message
              : "Unknown error"
          }`,
        ],
        warnings: [],
        info: {
          key: keys[index],
          url: "",
          size: 0,
          contentType: "",
          lastModified: new Date(),
          etag: "",
        },
      };
    }
  });
}

// ========================================
// Helper Functions
// ========================================

/** Parses a ListObjectsV2 response. */
function parseListObjectsResponse(
  xmlText: string,
  uploadConfig: UploadConfig,
): ListedFile[] {
  const files: ListedFile[] = [];
  for (const [, contents] of xmlText.matchAll(
    /<Contents>(.*?)<\/Contents>/gs,
  )) {
    const key = extractXmlValue(contents, "Key");
    if (!key) continue;
    files.push({
      key,
      url: getFileUrl(uploadConfig, key),
      size: parseInt(extractXmlValue(contents, "Size") || "0"),
      lastModified: new Date(
        extractXmlValue(contents, "LastModified") || Date.now(),
      ),
      etag: extractXmlValue(contents, "ETag")?.replace(/"/g, "") || "",
    });
  }
  return files;
}

/** The directories of a listing made with a delimiter. */
function parseCommonPrefixes(xmlText: string): string[] {
  return [
    ...xmlText.matchAll(/<CommonPrefixes>(.*?)<\/CommonPrefixes>/gs),
  ].flatMap(([, common]) => extractXmlValue(common, "Prefix") || []);
}

/** The text of the first `<tagName>` element, unescaped. */
function extractXmlValue(xml: string, tagName: string): string | null {
  const match = new RegExp(`<${tagName}>(.*?)</${tagName}>`, "s").exec(xml);
  return match ? unescapeXml(match[1]) : null;
}

const XML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/** In one pass, so that a file named `&lt;` keeps its name. */
function unescapeXml(text: string): string {
  return text.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi,
    (_entity, hex?: string, decimal?: string, name?: string) =>
      name
        ? XML_ENTITIES[name.toLowerCase()]
        : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(decimal)),
  );
}

/**
 * Sorts files by specified criteria
 */
function sortFiles(
  files: ListedFile[],
  sortBy: "key" | "size" | "modified",
  sortOrder: "asc" | "desc",
): ListedFile[] {
  const sorted = [...files].sort((a, b) => {
    let comparison = 0;

    switch (sortBy) {
      case "key":
        comparison = a.key.localeCompare(b.key);
        break;
      case "size":
        comparison = a.size - b.size;
        break;
      case "modified":
        comparison = a.lastModified.getTime() - b.lastModified.getTime();
        break;
    }

    return sortOrder === "desc" ? -comparison : comparison;
  });

  return sorted;
}

// ========================================
// DELETE OPERATIONS
// ========================================

/**
 * Delete a single file. A file that isn't there counts as deleted.
 *
 * @throws {UploadError} `STORAGE_ACCESS_DENIED` when the credential may not
 *   delete, `STORAGE_UNAVAILABLE` when the provider fails.
 */
export async function deleteFile(
  uploadConfig: UploadConfig,
  key: string,
): Promise<void> {
  const target = resolveTarget(uploadConfig.provider);
  const response = await createS3Client(uploadConfig).fetch(
    buildApiUrl(key, target),
    { method: "DELETE" },
  );
  if (!response.ok && response.status !== 404) {
    throw await storageError(response, "DELETE", key);
  }
  if (target.debug) logger.fileOperation("delete-success", key);
}

/**
 * Delete multiple files, 1000 per request. Files the provider refuses are in
 * `errors`; a request it refuses altogether throws.
 */
export async function deleteFiles(
  uploadConfig: UploadConfig,
  keys: string[],
): Promise<DeleteFilesResult> {
  const results: DeleteFilesResult = { deleted: [], errors: [] };
  for (let start = 0; start < keys.length; start += MAX_KEYS) {
    const batch = await deleteBatch(
      uploadConfig,
      keys.slice(start, start + MAX_KEYS),
    );
    results.deleted.push(...batch.deleted);
    results.errors.push(...batch.errors);
  }
  return results;
}

/**
 * Delete the files under a prefix (like deleting a "folder").
 *
 * Stops after `maxFiles` and says so in `isTruncated`; call it again for the
 * rest. An empty prefix is the whole bucket, so it is refused: a missing
 * variable must not be able to ask for that.
 */
export async function deleteFilesByPrefix(
  uploadConfig: UploadConfig,
  prefix: string,
  options: { dryRun?: boolean; maxFiles?: number } = {},
): Promise<DeleteByPrefixResult> {
  if (!prefix) {
    throw new UploadError(
      "VALIDATION_FAILED",
      "Refusing to delete by an empty prefix: that is every file in the bucket. To do it on purpose, pass the keys from storage.list to storage.delete.files().",
    );
  }
  const { dryRun = false, maxFiles = 10_000 } = options;

  // One more than the limit, to know whether anything is left.
  const found = await listFiles(uploadConfig, {
    prefix,
    maxFiles: maxFiles + 1,
  });
  const keys = found.slice(0, maxFiles).map((file) => file.key);

  const { deleted, errors } = dryRun
    ? { deleted: keys, errors: [] } // what would be deleted
    : await deleteFiles(uploadConfig, keys);
  return {
    filesFound: keys.length,
    deleted,
    errors,
    dryRun,
    isTruncated: found.length > maxFiles,
  };
}

/**
 * Helper function to delete a batch of files using S3's batch delete API
 */
async function deleteBatch(
  uploadConfig: UploadConfig,
  keys: string[],
): Promise<DeleteFilesResult> {
  // Create XML payload for batch delete
  const deleteXml = `<?xml version="1.0" encoding="UTF-8"?>
<Delete>
  ${keys.map((key) => `<Object><Key>${escapeXml(key)}</Key></Object>`).join("")}
</Delete>`;

  const url = `${bucketApiUrl(resolveTarget(uploadConfig.provider))}?delete`;

  const response = await createS3Client(uploadConfig).fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/xml",
      "Content-MD5": md5Base64(deleteXml),
    },
    body: deleteXml,
  });

  if (!response.ok) {
    throw await storageError(response, "DELETE");
  }

  const responseText = await response.text();
  return parseBatchDeleteResponse(responseText);
}

/**
 * Parse S3 batch delete response XML
 */
function parseBatchDeleteResponse(xmlText: string): DeleteFilesResult {
  const deleted: string[] = [];
  const errors: DeleteError[] = [];

  // Parse deleted objects
  const deletedMatches = xmlText.match(/<Deleted>[\s\S]*?<\/Deleted>/g) || [];
  for (const match of deletedMatches) {
    const key = extractXmlValue(match, "Key");
    if (key) {
      deleted.push(key);
    }
  }

  // Parse errors
  const errorMatches = xmlText.match(/<Error>[\s\S]*?<\/Error>/g) || [];
  for (const match of errorMatches) {
    const key = extractXmlValue(match, "Key");
    const code = extractXmlValue(match, "Code");
    const message = extractXmlValue(match, "Message");

    if (key) {
      errors.push({
        key,
        code: code || "UnknownError",
        message: message || "Unknown error occurred",
      });
    }
  }

  return { deleted, errors };
}

/**
 * Escape XML special characters
 */
function escapeXml(unsafe: string): string {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// ========================================
// DELETE OPERATION TYPES
// ========================================

export interface DeleteFilesResult {
  deleted: string[];
  errors: DeleteError[];
}

export interface DeleteError {
  key: string;
  code: string;
  message: string;
}

export interface DeleteByPrefixResult {
  filesFound: number;
  deleted: string[];
  errors: DeleteError[];
  dryRun: boolean;
  /** There are more files under the prefix than `maxFiles`. */
  isTruncated: boolean;
}
