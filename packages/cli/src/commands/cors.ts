/**
 * @fileoverview `pushduck cors check|apply` — does the bucket let the browser
 * upload from these origins, and make it so.
 *
 * Browser uploads go straight to the bucket, so its CORS rules — not the
 * app — decide whether they work. A missing origin fails the upload with a
 * bare network error; a rule that hides `ETag` fails every multipart upload.
 * Apps have worked around it with server-side proxy routes, pinned dev
 * ports and one-off scripts; these commands answer it directly.
 *
 * What the browser needs is `corsRequirements` from the library, and how a
 * provider's CORS is managed is its definition's `cors` — nothing here
 * branches on a provider's name.
 */

import { GetBucketCorsCommand, type S3Client } from "@aws-sdk/client-s3";
import chalk from "chalk";
import inquirer from "inquirer";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import {
  corsRequirements,
  corsRule,
  objectApiUrl,
  type CorsRule,
  type StorageTarget,
} from "pushduck/providers";
import {
  diffRules,
  fromS3Rule,
  mergeOrigins,
  normalizeOrigin,
  preflightHeaders,
  putBucketCors,
  reportOrigin,
  type CheckLine,
  type HttpAnswer,
} from "../utils/cors";
import {
  canPrompt,
  CLI,
  CliError,
  emit,
  EXIT_FAILED,
  EXIT_USAGE,
  say,
} from "../utils/output";
import {
  definitionOf,
  requireConfiguredProvider,
  resolveTarget,
  s3ClientFor,
  type ProviderCredentials,
  type ProviderType,
} from "../utils/provider-setup";

export interface CorsOptions {
  origin: string[];
  provider?: ProviderType;
  /** The bucket to use, when the caller has it. Else the environment's. */
  credentials?: ProviderCredentials;
  yes?: boolean;
}

/** What the commands do to the outside world, replaceable in tests. */
export interface CorsIO {
  log: (line?: string) => void;
  /** Asks a yes/no question; `undefined` when there is no one to ask. */
  confirm: (message: string) => Promise<boolean | undefined>;
}

const defaultIO: CorsIO = {
  log: say,
  confirm: async (message) => {
    if (!canPrompt()) return undefined;
    const { ok } = await inquirer.prompt<{ ok: boolean }>([
      { type: "confirm", name: "ok", message, default: false },
    ]);
    return ok;
  },
};

/**
 * The key preflights and the probe upload are addressed to. CORS is decided
 * per bucket, not per key, and nothing is ever written there.
 */
const PROBE_KEY = "pushduck-cors-check";

// ========================================
// check
// ========================================

/**
 * `pushduck cors check`.
 *
 * @returns The exit code: 1 when any origin would fail, or nothing could be
 *   checked
 */
export async function corsCheckCommand(
  options: CorsOptions,
  io: CorsIO = defaultIO,
): Promise<number> {
  const result = await checkCors(options, io);
  emit({ ...result });
  return result.ok ? 0 : EXIT_FAILED;
}

export interface CorsChecked {
  /** Every origin passes. False too when that could not be found out. */
  ok: boolean;
  bucket: string;
  provider: string;
  origins: Array<{ origin: string; checks: CheckLine[] }>;
  networkError?: string;
  /** The command that lets the origins in. */
  fix?: string;
}

/**
 * Reports, per origin, whether the browser can upload and download, and
 * whether it can read `ETag`.
 */
export async function checkCors(
  options: CorsOptions,
  io: CorsIO = defaultIO,
): Promise<CorsChecked> {
  const origins = parseOrigins(options.origin, false);
  const bucket = await resolveBucket(options);

  const { target, name, cors } = bucket;
  const requirements = corsRequirements(target);
  io.log(chalk.cyan(`Checking CORS on ${name} bucket "${target.bucket}"\n`));

  let rules: readonly CorsRule[] | undefined;
  if (cors.api === "s3") {
    const read = await readRules(s3ClientFor(target), target.bucket);
    if ("rules" in read) {
      rules = read.rules;
    } else {
      io.log(
        chalk.yellow(`Could not read the bucket's CORS rules: ${read.error}`),
      );
      if (cors.permissionHint) io.log(chalk.gray(cors.permissionHint));
      io.log(chalk.gray("Checking with preflight requests only.\n"));
    }
  } else {
    io.log(
      chalk.gray(
        `${name} does not expose bucket CORS through the S3 API; checking with preflight requests.\n`,
      ),
    );
  }

  const url = objectApiUrl(target, PROBE_KEY);
  let networkError: string | undefined;
  const send = (method: string, headers: Record<string, string>) =>
    sendHttp(method, url, headers).catch((error: Error) => {
      networkError ??= error.message;
      return undefined;
    });

  const reports: CorsChecked["origins"] = [];
  for (const origin of origins) {
    const preflights = await Promise.all(
      requirements.map((requirement) =>
        send("OPTIONS", preflightHeaders(origin, requirement)),
      ),
    );
    const actual = await send("PUT", probeUploadHeaders(origin, target));

    const lines = reportOrigin(origin, requirements, {
      rules,
      preflights,
      actual,
    });
    reports.push({ origin, checks: lines });
    printOrigin(origin, lines, io);
  }

  if (networkError) {
    io.log(
      chalk.yellow(`Could not reach ${new URL(url).host}: ${networkError}`),
    );
  }

  // An unanswered question is not a pass: with nothing reachable, every line
  // is unknown, and "will pass" would be a guess.
  const checks = reports.flatMap((report) => report.checks);
  const failed = checks.some((line) => line.status === "fail");
  const unknown = checks.filter((line) => line.status === "unknown");
  const unverified = unknown.some((line) => line.about === "request");
  const fix = `${CLI} cors apply --origin ${origins.join(" ")}`;
  const result: CorsChecked = {
    ok: !failed && !unverified,
    bucket: target.bucket,
    provider: name,
    origins: reports,
    ...(networkError ? { networkError } : {}),
    ...(failed ? { fix } : {}),
  };

  if (failed) {
    io.log(chalk.red("Browser uploads from some origins will fail."));
    io.log(`Fix: ${chalk.bold(fix)}`);
    return result;
  }
  if (unverified) {
    io.log(
      chalk.red(
        "Could not check: the bucket did not answer and its rules could not be read.",
      ),
    );
    io.log(`Check the credentials and the endpoint: ${CLI} test`);
    return result;
  }

  io.log(chalk.green("Browser uploads from every origin will pass CORS."));
  if (unknown.length > 0) {
    io.log(
      chalk.yellow(
        `Not confirmed: ${unknown.map((line) => line.label).join("; ")}`,
      ),
    );
  }
  return result;
}

/**
 * Headers for an upload `PUT` that cannot succeed: the signature is for a
 * credential that does not exist, so the provider refuses it and nothing is
 * written — but a provider that sends CORS headers on errors still shows
 * which response headers the page could read.
 */
function probeUploadHeaders(
  origin: string,
  target: Pick<StorageTarget, "region">,
): Record<string, string> {
  return {
    Origin: origin,
    "Content-Type": "application/octet-stream",
    "Content-Length": "0",
    Authorization: `AWS4-HMAC-SHA256 Credential=PUSHDUCKCORSCHECK/20000101/${target.region}/s3/aws4_request, SignedHeaders=host, Signature=0`,
  };
}

function printOrigin(origin: string, lines: CheckLine[], io: CorsIO): void {
  io.log(chalk.bold(origin));
  const width = Math.max(...lines.map((line) => line.label.length));
  for (const line of lines) {
    const mark =
      line.status === "pass"
        ? chalk.green("✓")
        : line.status === "fail"
          ? chalk.red("✗")
          : chalk.yellow("?");
    io.log(`  ${mark} ${line.label.padEnd(width)}  ${chalk.gray(line.detail)}`);
  }
  io.log();
}

// ========================================
// apply
// ========================================

/** `pushduck cors apply`. @returns The exit code */
export async function corsApplyCommand(
  options: CorsOptions,
  io: CorsIO = defaultIO,
): Promise<number> {
  emit({ ok: true, ...(await applyCors(options, io)) });
  return 0;
}

export interface CorsApplied {
  /** Whether the bucket allows the origins now. */
  applied: boolean;
  /** Origins it did not allow before. */
  added?: string[];
  /** What to do by hand, for a provider without a CORS API. */
  instructions?: string;
}

/**
 * Adds the origins to the bucket's CORS rules, keeping every other rule.
 *
 * Shows the change and asks first, unless `--yes`. Providers whose CORS is
 * not set through the S3 API get the exact steps instead.
 *
 * @throws {CliError} When the rules could not be read or written, or
 *   confirmation was needed and could not be asked for
 */
export async function applyCors(
  options: CorsOptions,
  io: CorsIO = defaultIO,
): Promise<CorsApplied> {
  const origins = parseOrigins(options.origin, true);
  const bucket = await resolveBucket(options);

  const { target, name, cors } = bucket;

  if (cors.api === "external") {
    const instructions = cors.instructions(
      [corsRule(origins, target)],
      target.bucket,
    );
    io.log(instructions);
    return { applied: false, instructions };
  }

  const client = s3ClientFor(target);
  const read = await readRules(client, target.bucket);
  if (!("rules" in read)) {
    throw new CliError(
      "CORS_READ_FAILED",
      `Could not read the bucket's CORS rules: ${read.error}`,
      { fix: cors.permissionHint },
    );
  }

  const { rules: next, added } = mergeOrigins(read.rules, origins, target);
  if (added.length === 0) {
    io.log(
      chalk.green(
        `${name} bucket "${target.bucket}" already allows browser uploads from ${origins.join(", ")}.`,
      ),
    );
    return { applied: true, added };
  }

  io.log(chalk.cyan(`CORS rules for ${name} bucket "${target.bucket}":\n`));
  for (const line of diffRules(read.rules, next)) {
    io.log(
      line.startsWith("+")
        ? chalk.green(line)
        : line.startsWith("-")
          ? chalk.red(line)
          : chalk.gray(line),
    );
  }
  io.log();

  if (!options.yes) {
    const ok = await io.confirm("Apply these rules?");
    if (ok === undefined) {
      throw new CliError(
        "CONFIRMATION_REQUIRED",
        "Not applied: there is no terminal to confirm the change in.",
        { exitCode: EXIT_USAGE, fix: "Re-run with --yes to apply it." },
      );
    }
    if (!ok) {
      io.log("Not applied.");
      return { applied: false };
    }

    // PutBucketCors replaces the whole configuration and has no condition to
    // guard it, so a change made while the prompt was open would be lost.
    // Re-read and refuse rather than overwrite what was not shown.
    const again = await readRules(client, target.bucket);
    if (
      !("rules" in again) ||
      JSON.stringify(again.rules) !== JSON.stringify(read.rules)
    ) {
      throw new CliError(
        "CORS_CHANGED",
        "The bucket's CORS rules changed while waiting. Nothing was applied.",
        { fix: "Run the command again." },
      );
    }
  }

  try {
    await client.send(putBucketCors(target.bucket, next));
  } catch (error) {
    throw new CliError(
      "CORS_WRITE_FAILED",
      `Could not update the bucket's CORS rules: ${errorMessage(error)}`,
      { fix: cors.permissionHint },
    );
  }

  io.log(chalk.green(`✓ Allowed ${added.join(", ")}`));
  const concrete = added.filter((origin) => !origin.includes("*"));
  if (concrete.length > 0) {
    io.log(
      chalk.gray(
        `Verify (changes can take a few seconds to apply): ${CLI} cors check --origin ${concrete.join(" ")}`,
      ),
    );
  }
  return { applied: true, added };
}

// ========================================
// Shared
// ========================================

function parseOrigins(
  inputs: readonly string[] | undefined,
  allowPattern: boolean,
): string[] {
  try {
    const origins = (inputs ?? []).map((input) =>
      normalizeOrigin(input, { allowPattern }),
    );
    if (origins.length === 0) throw new Error("Pass at least one --origin");
    return [...new Set(origins)];
  } catch (error) {
    throw new CliError("INVALID_ORIGIN", errorMessage(error), {
      exitCode: EXIT_USAGE,
    });
  }
}

/**
 * The bucket the app is configured for: the same credential lookup as
 * `pushduck test`, resolved through the library like the server does.
 */
async function resolveBucket({
  provider,
  credentials,
}: Pick<CorsOptions, "provider" | "credentials">) {
  const found =
    provider && credentials
      ? { provider, credentials }
      : await requireConfiguredProvider(provider);
  try {
    const target = resolveTarget(found.credentials, found.provider);
    return { target, ...definitionOf(found.provider) };
  } catch (error) {
    throw new CliError("CONFIG_INVALID", errorMessage(error));
  }
}

/** The bucket's rules; none configured reads as an empty list. */
async function readRules(
  client: S3Client,
  bucket: string,
): Promise<{ rules: CorsRule[] } | { error: string }> {
  try {
    const result = await client.send(
      new GetBucketCorsCommand({ Bucket: bucket }),
    );
    return { rules: (result.CORSRules ?? []).map(fromS3Rule) };
  } catch (error) {
    if ((error as { name?: string }).name === "NoSuchCORSConfiguration") {
      return { rules: [] };
    }
    return { error: errorMessage(error) };
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { name?: string }).name;
    return code && code !== "Error" && !error.message.includes(code)
      ? `${code}: ${error.message}`
      : error.message;
  }
  return String(error);
}

/**
 * One HTTP request through `node:http`, so the headers a browser would send —
 * `Origin` included, which fetch implementations may refuse to set — go out
 * exactly as written, on every Node version the CLI supports.
 */
function sendHttp(
  method: string,
  url: string,
  headers: Record<string, string>,
): Promise<HttpAnswer> {
  const send = url.startsWith("https:") ? httpsRequest : httpRequest;

  return new Promise((resolve, reject) => {
    const req = send(url, { method, headers, timeout: 10_000 }, (res) => {
      res.resume();
      res.on("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          headers: Object.fromEntries(
            Object.entries(res.headers).map(([key, value]) => [
              key,
              Array.isArray(value) ? value.join(", ") : value,
            ]),
          ),
        }),
      );
    });
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", reject);
    req.end();
  });
}
