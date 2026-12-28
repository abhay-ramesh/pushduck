/**
 * What a route accepts, as plain data, and the one function that applies it.
 *
 * Rules are parsed when the route is defined, so a size nobody can read fails
 * at startup instead of refusing every upload.
 */

import { UploadError, type UploadErrorCode } from "../errors";

/** Common MIME types, for autocomplete. Any other string is accepted too. */
export type MimeType =
  | "image/*"
  | "image/jpeg"
  | "image/png"
  | "image/gif"
  | "image/webp"
  | "image/avif"
  | "image/heic"
  | "image/svg+xml"
  | "image/bmp"
  | "image/tiff"
  | "application/pdf"
  | "application/msword"
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  | "application/vnd.ms-excel"
  | "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  | "application/vnd.ms-powerpoint"
  | "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  | "text/plain"
  | "text/csv"
  | "text/html"
  | "text/css"
  | "text/markdown"
  | "application/json"
  | "application/xml"
  | "application/javascript"
  | "video/*"
  | "video/mp4"
  | "video/webm"
  | "video/quicktime"
  | "video/x-msvideo"
  | "video/x-matroska"
  | "audio/*"
  | "audio/mpeg"
  | "audio/wav"
  | "audio/ogg"
  | "audio/flac"
  | "audio/aac"
  | "application/zip"
  | "application/gzip"
  | "application/x-tar"
  | "application/vnd.rar"
  | "application/x-7z-compressed"
  | (string & {});

/** The limits `upload.file()` and `upload.image()` take. */
export interface FileConstraints {
  /** Largest file accepted: `'10MB'`, or a number of bytes. */
  maxSize?: string | number;
  /** Smallest file accepted: `'1KB'`, or a number of bytes. */
  minSize?: string | number;
  /**
   * Accepted files, read like HTML `<input accept>`: MIME types
   * (`'image/jpeg'`), wildcards (`'image/*'`) and extensions (`'.pdf'`).
   * A file matching any entry passes.
   */
  accept?: MimeType | readonly MimeType[];
  /** MIME types only. Prefer `accept`. */
  allowedTypes?: readonly string[];
  /** Extensions only, with or without the dot. Prefer `accept`. */
  allowedExtensions?: readonly string[];
  /** Most files one upload may contain. */
  maxFiles?: number;
}

/** A file as the client declared it. Its bytes never reach the server. */
export interface DeclaredFile {
  name: string;
  size: number;
  type: string;
}

/**
 * A file from a request, with the strings it may have left out. A client that
 * can't name a type sends none, and that is a file to refuse, not a crash.
 */
export function declaredFile<T extends Partial<DeclaredFile>>(
  file: T,
): T & Pick<DeclaredFile, "name" | "type"> {
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return { ...file, name: text(file?.name), type: text(file?.type) };
}

/** Why a file was refused: a code to branch on, a message to show. */
export interface Rejection {
  code: UploadErrorCode;
  message: string;
}

/** {@link FileConstraints} in the form files are compared in. */
export interface FileRules {
  readonly maxBytes?: number;
  readonly minBytes?: number;
  /** Lower case. */
  readonly types?: readonly string[];
  /** Lower case, without the dot. */
  readonly extensions?: readonly string[];
  /**
   * Whether `types` and `extensions` are alternatives: they came from one
   * `accept` list, where matching any entry is enough.
   */
  readonly eitherMatches?: boolean;
  readonly maxFiles?: number;
}

/** `rules` with each limit named in `constraints` replaced. */
export function withConstraints(
  rules: FileRules,
  constraints: FileConstraints,
): FileRules {
  const { accept, maxSize, minSize, maxFiles } = constraints;
  const next: { -readonly [K in keyof FileRules]: FileRules[K] } = { ...rules };

  if (maxSize !== undefined) next.maxBytes = parseSize(maxSize);
  if (minSize !== undefined) next.minBytes = parseSize(minSize);
  if (maxFiles !== undefined) next.maxFiles = maxFiles;

  if (accept?.length) {
    const entries = typeof accept === "string" ? [accept] : accept;
    const types = entries.filter((entry) => !entry.startsWith("."));
    const extensions = entries.filter((entry) => entry.startsWith("."));

    // The whole list is replaced, as every other limit is. Keeping the side a
    // new list doesn't mention left a route refusing what it had just allowed.
    next.types = lowerCase(types);
    next.extensions = withoutDots(extensions);
    next.eitherMatches = types.length > 0 && extensions.length > 0;
  }
  if (constraints.allowedTypes) {
    next.types = lowerCase(constraints.allowedTypes);
  }
  if (constraints.allowedExtensions) {
    next.extensions = withoutDots(constraints.allowedExtensions);
  }

  return next;
}

/** Why `file` breaks `rules`, or null when it doesn't. */
export function checkFile(
  rules: FileRules,
  file: DeclaredFile,
): Rejection | null {
  const { maxBytes, minBytes, types = [], extensions = [] } = rules;

  if (maxBytes !== undefined && file.size > maxBytes) {
    return {
      code: "FILE_TOO_LARGE",
      message: `File size ${formatSize(file.size)} exceeds maximum ${formatSize(maxBytes)}`,
    };
  }
  if (minBytes !== undefined && file.size < minBytes) {
    return {
      code: "VALIDATION_FAILED",
      message: `File size ${formatSize(file.size)} is below minimum ${formatSize(minBytes)}`,
    };
  }

  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const typeMatches = types.length === 0 || matchesType(file.type, types);
  const extensionMatches =
    extensions.length === 0 || extensions.includes(extension);

  if (typeMatches && extensionMatches) return null;

  const typeList = types.join(", ");
  const extensionList = extensions.map((e) => `.${e}`).join(", ");

  if (rules.eitherMatches) {
    if (typeMatches || extensionMatches) return null;
    return {
      code: "FILE_TYPE_NOT_ALLOWED",
      message: `File type ${file.type} and extension .${extension} are not allowed. Allowed types: ${typeList}, allowed extensions: ${extensionList}`,
    };
  }

  return {
    code: "FILE_TYPE_NOT_ALLOWED",
    message: typeMatches
      ? `File extension .${extension} is not allowed. Allowed extensions: ${extensionList}`
      : `File type ${file.type} is not allowed. Allowed types: ${typeList}`,
  };
}

function matchesType(type: string, allowed: readonly string[]): boolean {
  const actual = type.toLowerCase();
  return allowed.some((entry) => {
    if (entry === "*" || entry === "*/*") return true;
    return entry.endsWith("/*")
      ? actual.startsWith(entry.slice(0, -1))
      : actual === entry;
  });
}

const lowerCase = (values: readonly string[]) =>
  values.map((value) => value.toLowerCase());

const withoutDots = (extensions: readonly string[]) =>
  lowerCase(extensions).map((extension) => extension.replace(/^\./, ""));

const UNITS = ["B", "KB", "MB", "GB", "TB"];

function parseSize(size: string | number): number {
  if (typeof size === "number" && size >= 0) return size;

  const match = /^(\d+(?:\.\d+)?)\s*(B|KB|MB|GB|TB)?$/i.exec(String(size));
  if (!match) {
    throw new UploadError(
      "CONFIG_INVALID",
      `Cannot read "${size}" as a file size. Use bytes, or a string such as "500KB" or "5MB".`,
      { meta: { size } },
    );
  }

  const unit = UNITS.indexOf((match[2] ?? "B").toUpperCase());
  return Number(match[1]) * 1024 ** unit;
}

function formatSize(bytes: number): string {
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < UNITS.length - 1) {
    size /= 1024;
    unit++;
  }
  return `${size.toFixed(unit === 0 ? 0 : 1)}${UNITS[unit]}`;
}
