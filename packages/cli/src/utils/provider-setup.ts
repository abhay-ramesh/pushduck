import {
  BucketLocationConstraint,
  CreateBucketCommand,
  HeadBucketCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import chalk from "chalk";
import {
  corsRule,
  createProvider,
  PROVIDERS,
  toStorageTarget,
  type BucketCorsSupport,
  type ProviderType as RegistryProviderType,
  type StorageTarget,
} from "pushduck/providers";
import { config as loadEnvFile } from "dotenv";
import inquirer from "inquirer";
import { readFile } from "node:fs/promises";
import ora from "ora";
import { putBucketCors } from "./cors";
import { canPrompt, CliError, EXIT_USAGE, say } from "./output";

export type ProviderType =
  "aws" | "cloudflare-r2" | "digitalocean" | "minio" | "neon" | "gcs";

export interface ProviderConfig {
  type: ProviderType;
  region: string;
  bucket: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  endpoint?: string;
  accountId?: string; // For Cloudflare R2
}

export interface ProviderCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  bucket: string;
  endpoint?: string;
  accountId?: string;
  /**
   * Cloudflare R2: the bucket's jurisdiction (`eu`, `fedramp`, `us`), from
   * `CLOUDFLARE_R2_JURISDICTION`. Buckets in a jurisdiction are only
   * reachable through that jurisdiction's endpoint.
   */
  jurisdiction?: string;
}

const PROVIDER_INFO = {
  aws: {
    name: "AWS S3",
    description: "Most popular, enterprise-ready",
    envVars: [
      "AWS_ACCESS_KEY_ID",
      "AWS_SECRET_ACCESS_KEY",
      "AWS_REGION",
      "S3_BUCKET",
    ],
    regions: [
      {
        name: "us-east-1 (N. Virginia)",
        value: "us-east-1",
        description: "Default, lowest latency for US East",
      },
      {
        name: "us-west-2 (Oregon)",
        value: "us-west-2",
        description: "West Coast, cheaper data transfer",
      },
      {
        name: "eu-west-1 (Ireland)",
        value: "eu-west-1",
        description: "Europe, GDPR compliant",
      },
      {
        name: "ap-southeast-1 (Singapore)",
        value: "ap-southeast-1",
        description: "Asia Pacific",
      },
    ],
  },
  "cloudflare-r2": {
    name: "Cloudflare R2",
    description: "Zero egress fees, global CDN",
    envVars: [
      "CLOUDFLARE_R2_ACCESS_KEY_ID",
      "CLOUDFLARE_R2_SECRET_ACCESS_KEY",
      "R2_BUCKET",
      "CLOUDFLARE_ACCOUNT_ID",
    ],
    regions: [
      {
        name: "auto",
        value: "auto",
        description: "Automatic region selection",
      },
    ],
  },
  digitalocean: {
    name: "DigitalOcean Spaces",
    description: "Simple pricing, developer-friendly",
    envVars: [
      "DO_SPACES_ACCESS_KEY_ID",
      "DO_SPACES_SECRET_ACCESS_KEY",
      "DO_SPACES_REGION",
      "DO_SPACES_BUCKET",
    ],
    regions: [
      { name: "nyc3 (New York)", value: "nyc3", description: "US East Coast" },
      {
        name: "sfo3 (San Francisco)",
        value: "sfo3",
        description: "US West Coast",
      },
      { name: "ams3 (Amsterdam)", value: "ams3", description: "Europe" },
      { name: "sgp1 (Singapore)", value: "sgp1", description: "Asia Pacific" },
    ],
  },
  minio: {
    name: "MinIO",
    description: "Self-hosted, S3-compatible",
    envVars: [
      "MINIO_ACCESS_KEY_ID",
      "MINIO_SECRET_ACCESS_KEY",
      "MINIO_ENDPOINT",
      "MINIO_BUCKET",
    ],
    regions: [
      { name: "us-east-1", value: "us-east-1", description: "Default region" },
    ],
  },
  neon: {
    name: "Neon",
    description: "Branchable storage built into Postgres",
    envVars: [
      "AWS_ACCESS_KEY_ID",
      "AWS_SECRET_ACCESS_KEY",
      "AWS_ENDPOINT_URL_S3",
      "AWS_REGION",
      "NEON_STORAGE_BUCKET",
    ],
    // No picker: a Neon branch endpoint carries its region, and the library
    // reads it from there. Asking first — before the endpoint — invited a
    // guess that contradicts it.
    regions: [],
  },
  gcs: {
    name: "Google Cloud Storage",
    description: "Advanced features, ML integration",
    envVars: ["GCS_ACCESS_KEY_ID", "GCS_SECRET_ACCESS_KEY", "GCS_BUCKET"],
    regions: [
      { name: "us-central1", value: "us-central1", description: "US Central" },
      {
        name: "europe-west1",
        value: "europe-west1",
        description: "Europe West",
      },
    ],
  },
};

/**
 * The library's name for each provider the CLI offers.
 *
 * The CLI keeps its own short names (`--provider digitalocean`) for the
 * prompts and flags; everything about where requests go comes from the same
 * provider definitions the server uses.
 */
const REGISTRY_KEY: Record<ProviderType, RegistryProviderType> = {
  aws: "aws",
  "cloudflare-r2": "cloudflareR2",
  digitalocean: "digitalOceanSpaces",
  minio: "minio",
  neon: "neonStorage",
  gcs: "gcs",
};

/**
 * Resolves the collected credentials exactly as the server will — endpoint,
 * signing region, path style — so a bucket the CLI can reach is one the app
 * can reach, and an unset region falls back to the provider's own default
 * (or, for Neon, the region in its endpoint) instead of failing.
 *
 * @throws {Error} When the credentials do not make a valid provider config
 */
export function resolveTarget(
  credentials: Partial<ProviderCredentials>,
  provider: ProviderType,
): StorageTarget {
  const key = REGISTRY_KEY[provider];
  const accepted = new Set<string>(PROVIDERS[key].fields);

  // Only the options this provider takes, and only the ones that are set:
  // an empty region must mean "use the default", not "sign with no region".
  const options = Object.fromEntries(
    Object.entries({
      bucket: credentials.bucket,
      accessKeyId: credentials.accessKeyId,
      secretAccessKey: credentials.secretAccessKey,
      region: credentials.region,
      endpoint: credentials.endpoint,
      accountId: credentials.accountId,
      jurisdiction: credentials.jurisdiction,
    }).filter(([option, value]) => accepted.has(option) && value),
  );

  return toStorageTarget(createProvider(key, options as never));
}

/**
 * The library's definition of this provider — its display name and how its
 * bucket CORS is managed — so the CLI never branches on a provider's name.
 */
export function definitionOf(provider: ProviderType): {
  name: string;
  cors: BucketCorsSupport;
} {
  return PROVIDERS[REGISTRY_KEY[provider]];
}

export function s3ClientFor(target: StorageTarget): S3Client {
  return new S3Client({
    region: target.region,
    endpoint: target.endpoint,
    forcePathStyle: target.forcePathStyle === true,
    credentials: {
      accessKeyId: target.accessKeyId,
      secretAccessKey: target.secretAccessKey,
    },
  });
}

/**
 * The provider to set up: `--provider`, the one whose credentials are already
 * configured, or an answer.
 */
export async function selectProvider(
  options: { provider?: ProviderType; yes?: boolean } = {},
): Promise<ProviderType> {
  if (options.provider) return options.provider;

  const configured = (await findConfiguredProvider())?.provider;
  if (!canPrompt(options)) {
    if (configured) return configured;
    throw new CliError("PROVIDER_REQUIRED", "Which storage provider?", {
      exitCode: EXIT_USAGE,
      fix: `Pass --provider with one of: ${PROVIDER_TYPES.join(", ")}`,
      details: { choices: PROVIDER_TYPES },
    });
  }

  const { provider } = await inquirer.prompt<{ provider: ProviderType }>([
    {
      type: "list",
      name: "provider",
      message: "Storage provider:",
      choices: Object.entries(PROVIDER_INFO).map(([key, info]) => ({
        name: `${info.name.padEnd(20)} ${chalk.gray(info.description)}`,
        value: key as ProviderType,
        short: info.name,
      })),
      default: configured ?? "aws",
    },
  ]);
  return provider;
}

export async function detectExistingCredentials(
  provider: ProviderType,
): Promise<Partial<ProviderCredentials>> {
  const credentials: Partial<ProviderCredentials> = {};

  // Check environment variables based on provider
  switch (provider) {
    case "aws":
      credentials.accessKeyId = process.env.AWS_ACCESS_KEY_ID;
      credentials.secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
      credentials.region = process.env.AWS_REGION;
      // S3_BUCKET_NAME is what the docs called it until 0.9.
      credentials.bucket =
        process.env.S3_BUCKET ||
        process.env.AWS_S3_BUCKET ||
        process.env.S3_BUCKET_NAME;
      break;

    case "cloudflare-r2":
      credentials.accessKeyId =
        process.env.CLOUDFLARE_R2_ACCESS_KEY_ID || process.env.R2_ACCESS_KEY_ID;
      credentials.secretAccessKey =
        process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY ||
        process.env.R2_SECRET_ACCESS_KEY;
      credentials.bucket =
        process.env.R2_BUCKET || process.env.CLOUDFLARE_R2_BUCKET;
      credentials.accountId =
        process.env.CLOUDFLARE_ACCOUNT_ID || process.env.R2_ACCOUNT_ID;
      credentials.jurisdiction =
        process.env.CLOUDFLARE_R2_JURISDICTION || process.env.R2_JURISDICTION;
      credentials.region = "auto";
      break;

    case "digitalocean":
      credentials.accessKeyId = process.env.DO_SPACES_ACCESS_KEY_ID;
      credentials.secretAccessKey = process.env.DO_SPACES_SECRET_ACCESS_KEY;
      credentials.region = process.env.DO_SPACES_REGION;
      credentials.bucket = process.env.DO_SPACES_BUCKET;
      break;

    case "minio":
      credentials.accessKeyId = process.env.MINIO_ACCESS_KEY_ID;
      credentials.secretAccessKey = process.env.MINIO_SECRET_ACCESS_KEY;
      credentials.endpoint = process.env.MINIO_ENDPOINT;
      credentials.bucket = process.env.MINIO_BUCKET;
      credentials.region = process.env.MINIO_REGION || "us-east-1";
      break;

    case "neon":
      // The variables `neon env pull` writes for the linked branch
      credentials.accessKeyId = process.env.AWS_ACCESS_KEY_ID;
      credentials.secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
      credentials.endpoint = process.env.AWS_ENDPOINT_URL_S3;
      credentials.region = process.env.AWS_REGION;
      credentials.bucket = process.env.NEON_STORAGE_BUCKET;
      break;

    case "gcs":
      credentials.accessKeyId = process.env.GCS_ACCESS_KEY_ID;
      credentials.secretAccessKey = process.env.GCS_SECRET_ACCESS_KEY;
      credentials.region = process.env.GCS_REGION || "us-central1";
      credentials.bucket = process.env.GCS_BUCKET;
      break;
  }

  return credentials;
}

/** Where each provider's page says how to get a bucket and a key. */
export const PROVIDER_DOCS: Record<ProviderType, string> = {
  aws: "https://pushduck.org/docs/providers/aws-s3",
  "cloudflare-r2": "https://pushduck.org/docs/providers/cloudflare-r2",
  digitalocean: "https://pushduck.org/docs/providers/digitalocean-spaces",
  minio: "https://pushduck.org/docs/providers/minio",
  neon: "https://pushduck.org/docs/providers/neon-object-storage",
  gcs: "https://pushduck.org/docs/providers/google-cloud",
};

/** Every provider the CLI offers, in the order credentials are looked for. */
export const PROVIDER_TYPES = Object.keys(PROVIDER_INFO) as ProviderType[];

/** Fills the environment from the project's env files. Variables already set win. */
export function loadProjectEnv(): void {
  for (const path of [".env.local", ".env"]) {
    loadEnvFile({ path, quiet: true });
  }
}

/** The variables this provider's setup reads that have no value. */
export function missingEnv(
  credentials: Partial<ProviderCredentials>,
  provider: ProviderType,
): string[] {
  const all = {
    accessKeyId: "",
    secretAccessKey: "",
    region: "",
    bucket: "",
    ...credentials,
  };
  return Object.entries(generateEnvVariables(all, provider))
    .filter(([, value]) => !value)
    .map(([key]) => key);
}

/**
 * The provider whose credentials are configured, and those credentials.
 *
 * Reads the environment, after filling it from `.env.local` and `.env` in the
 * working directory — the files the generated config tells people to use.
 * Variables already set win. With `provider`, only that provider is
 * considered; otherwise the first with a key pair and a bucket.
 */
export async function findConfiguredProvider(
  provider?: ProviderType,
): Promise<
  { provider: ProviderType; credentials: ProviderCredentials } | undefined
> {
  loadProjectEnv();

  for (const candidate of provider ? [provider] : PROVIDER_TYPES) {
    const credentials = await detectExistingCredentials(candidate);
    if (
      credentials.accessKeyId &&
      credentials.secretAccessKey &&
      credentials.bucket
    ) {
      return {
        provider: candidate,
        credentials: {
          ...credentials,
          accessKeyId: credentials.accessKeyId,
          secretAccessKey: credentials.secretAccessKey,
          bucket: credentials.bucket,
          region: credentials.region ?? "",
        },
      };
    }
  }

  return undefined;
}

/**
 * {@link findConfiguredProvider}, or an error naming the variables to set.
 *
 * Without `provider`, the variables are those of the provider the app's upload
 * config names.
 */
export async function requireConfiguredProvider(provider?: ProviderType) {
  const found = await findConfiguredProvider(provider);
  if (found) return found;

  const likely = provider ?? (await likelyProvider());
  if (!likely) {
    throw new CliError(
      "CREDENTIALS_MISSING",
      "No storage credentials in the environment, .env.local or .env.",
      { fix: "Set up storage first: npx @pushduck/cli@latest init" },
    );
  }
  const missing = missingEnv(await detectExistingCredentials(likely), likely);
  throw new CliError(
    "CREDENTIALS_MISSING",
    `No value for ${missing.join(", ")} in the environment, .env.local or .env.`,
    {
      fix: `Set them in .env.local. Where to find them: ${PROVIDER_DOCS[likely]}`,
      details: { provider: likely, missingEnv: missing },
    },
  );
}

async function likelyProvider(): Promise<ProviderType | undefined> {
  for (const file of ["lib/upload-config", "src/lib/upload-config"]) {
    for (const ext of ["ts", "js"]) {
      const source = await readFile(`${file}.${ext}`, "utf8").catch(() => "");
      const key = /\.provider\(\s*["'](\w+)["']/.exec(source)?.[1];
      const match = PROVIDER_TYPES.find((type) => REGISTRY_KEY[type] === key);
      if (match) return match;
    }
  }
  return undefined;
}

/**
 * What is known, plus answers for what is not. With no one to ask, unknown
 * values stay empty: they become empty lines in `.env.local` to fill in, and
 * {@link missingEnv} names them.
 */
export async function completeCredentials(
  provider: ProviderType,
  existing: Partial<ProviderCredentials>,
  options: { yes?: boolean } = {},
): Promise<ProviderCredentials> {
  const providerInfo = PROVIDER_INFO[provider];
  const onlyRegion =
    providerInfo.regions.length === 1 ? providerInfo.regions[0].value : "";
  if (!canPrompt(options)) {
    return {
      ...existing,
      accessKeyId: existing.accessKeyId ?? "",
      secretAccessKey: existing.secretAccessKey ?? "",
      region: existing.region || onlyRegion,
      bucket: existing.bucket ?? "",
    };
  }
  const questions = [];

  // Region selection
  if (!existing.region && providerInfo.regions.length > 1) {
    questions.push({
      type: "list",
      name: "region",
      message: "Select your region:",
      choices: providerInfo.regions.map((r) => ({
        name: `${r.name.padEnd(30)} ${chalk.gray(r.description)}`,
        value: r.value,
        short: r.name,
      })),
      default: providerInfo.regions[0].value,
    });
  }

  // Bucket name
  if (!existing.bucket) {
    questions.push({
      type: "input",
      name: "bucket",
      message: "S3 Bucket name:",
      default: `my-app-uploads-${new Date().getFullYear()}`,
      validate: (input: string) => {
        if (!input || input.length < 3) {
          return "Bucket name must be at least 3 characters long";
        }
        if (!/^[a-z0-9-]+$/.test(input)) {
          return "Bucket name must be lowercase letters, numbers, and hyphens only";
        }
        return true;
      },
    });
  }

  // Provider-specific prompts
  if (provider === "cloudflare-r2" && !existing.accountId) {
    questions.push({
      type: "input",
      name: "accountId",
      message: "Cloudflare Account ID:",
      validate: (input: string) => (input ? true : "Account ID is required"),
    });
  }

  if (provider === "minio" && !existing.endpoint) {
    questions.push({
      type: "input",
      name: "endpoint",
      message: "MinIO Endpoint:",
      default: "localhost:9000",
      validate: (input: string) => (input ? true : "Endpoint is required"),
    });
  }

  if (provider === "neon" && !existing.endpoint) {
    questions.push({
      type: "input",
      name: "endpoint",
      message: "Neon branch storage endpoint (AWS_ENDPOINT_URL_S3):",
      validate: (input: string) =>
        input.startsWith("https://")
          ? true
          : "Endpoint must be an https:// URL, e.g. https://br-....storage.c-6.us-east-2.aws.neon.tech",
    });
  }

  const answers = await inquirer.prompt(questions);

  return {
    accessKeyId: existing.accessKeyId || "",
    secretAccessKey: existing.secretAccessKey || "",
    region:
      existing.region || answers.region || providerInfo.regions[0]?.value || "",
    bucket: existing.bucket || answers.bucket,
    endpoint: existing.endpoint || answers.endpoint,
    accountId: existing.accountId || answers.accountId,
    jurisdiction: existing.jurisdiction,
  };
}

/**
 * `us-east-1` is S3's default and must not be sent as a LocationConstraint,
 * and the SDK types the field as the closed set of AWS region names. Region
 * names outside that set (R2's `auto`, Spaces' `nyc3`, ...) select the
 * provider's default, which these services derive from the endpoint, so the
 * constraint is omitted for them too.
 */
function toCreateBucketConfiguration(
  region: string,
): { LocationConstraint: BucketLocationConstraint } | undefined {
  if (region === "us-east-1" || !isBucketLocationConstraint(region)) {
    return undefined;
  }
  return { LocationConstraint: region };
}

function isBucketLocationConstraint(
  region: string,
): region is BucketLocationConstraint {
  return (Object.values(BucketLocationConstraint) as string[]).includes(region);
}

export async function createS3Bucket(
  credentials: ProviderCredentials,
  provider: ProviderType,
): Promise<ConnectionResult> {
  const spinner = ora("Creating S3 bucket...").start();

  try {
    const target = resolveTarget(credentials, provider);
    const s3Client = s3ClientFor(target);

    // Check if bucket already exists
    try {
      await s3Client.send(
        new HeadBucketCommand({ Bucket: credentials.bucket }),
      );
      spinner.succeed("Bucket already exists");
      return { ok: true };
    } catch {
      // Bucket doesn't exist, create it
    }

    // Create bucket
    await s3Client.send(
      new CreateBucketCommand({
        Bucket: credentials.bucket,
        CreateBucketConfiguration: toCreateBucketConfiguration(target.region),
      }),
    );

    spinner.succeed("Bucket created successfully");

    // The rule the browser client needs, for any origin: a new bucket has no
    // app origin to name yet. `pushduck cors apply --origin` narrows it.
    // Providers that keep CORS outside the S3 API say how to set it instead
    // of failing a bucket that was just created.
    const { cors } = definitionOf(provider);
    const rule = corsRule(["*"], target);
    if (cors.api === "s3") {
      try {
        await s3Client.send(putBucketCors(credentials.bucket, [rule]));
        say(chalk.green("✓ CORS configured for browser uploads"));
      } catch (error) {
        say(chalk.yellow("⚠ Could not set the bucket's CORS rules"));
        say(
          chalk.gray(
            `  ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
        if (cors.permissionHint) say(chalk.gray(`  ${cors.permissionHint}`));
      }
    } else {
      say(chalk.yellow("⚠ Set the bucket's CORS rules yourself:"));
      say(cors.instructions([rule], credentials.bucket));
    }

    return { ok: true };
  } catch (error) {
    const reason = explainStorageError(error, credentials);
    spinner.fail(`Could not create the bucket: ${reason}`);
    return { ok: false, reason };
  }
}

/** Whether the storage could be used, and if not, why in one sentence. */
export type ConnectionResult = { ok: true } | { ok: false; reason: string };

/**
 * A `HeadBucket` failure has no body, so the SDK reports it as "UnknownError"
 * or a bare "403". The status says what is wrong.
 */
export function explainStorageError(
  error: unknown,
  { bucket }: Pick<ProviderCredentials, "bucket">,
): string {
  const { name, code, message, $metadata } = error as {
    name?: string;
    code?: string;
    message?: string;
    $metadata?: { httpStatusCode?: number };
  };
  switch ($metadata?.httpStatusCode) {
    case 301:
      return `the bucket "${bucket}" is in another region (HTTP 301). Check the region.`;
    case 400:
      return `the request was refused (HTTP 400). Check the access key, the region and the endpoint.`;
    case 401:
    case 403:
      return `access denied (HTTP ${$metadata.httpStatusCode}). The key is wrong, or it may not use the bucket "${bucket}".`;
    case 404:
      return `the bucket "${bucket}" does not exist (HTTP 404).`;
  }
  if (code === "ENOTFOUND" || code === "ECONNREFUSED") {
    return `could not reach the storage endpoint (${message ?? code}).`;
  }
  return message || code || name || String(error);
}

export async function testConnection(
  credentials: ProviderCredentials,
  provider: ProviderType,
): Promise<ConnectionResult> {
  const spinner = ora("Connecting to the bucket...").start();

  try {
    const s3Client = s3ClientFor(resolveTarget(credentials, provider));

    await s3Client.send(new HeadBucketCommand({ Bucket: credentials.bucket }));

    spinner.succeed(`Connected to the bucket "${credentials.bucket}"`);
    return { ok: true };
  } catch (error) {
    const reason = explainStorageError(error, credentials);
    spinner.fail(`Could not use the bucket: ${reason}`);
    return { ok: false, reason };
  }
}

export function generateEnvVariables(
  credentials: ProviderCredentials,
  provider: ProviderType,
): Record<string, string> {
  const env: Record<string, string> = {};

  switch (provider) {
    case "aws":
      env["AWS_ACCESS_KEY_ID"] = credentials.accessKeyId;
      env["AWS_SECRET_ACCESS_KEY"] = credentials.secretAccessKey;
      env["AWS_REGION"] = credentials.region;
      env["S3_BUCKET"] = credentials.bucket;
      break;

    case "cloudflare-r2":
      env["CLOUDFLARE_R2_ACCESS_KEY_ID"] = credentials.accessKeyId;
      env["CLOUDFLARE_R2_SECRET_ACCESS_KEY"] = credentials.secretAccessKey;
      env["R2_BUCKET"] = credentials.bucket;
      env["CLOUDFLARE_ACCOUNT_ID"] = credentials.accountId || "";
      break;

    case "digitalocean":
      env["DO_SPACES_ACCESS_KEY_ID"] = credentials.accessKeyId;
      env["DO_SPACES_SECRET_ACCESS_KEY"] = credentials.secretAccessKey;
      env["DO_SPACES_REGION"] = credentials.region;
      env["DO_SPACES_BUCKET"] = credentials.bucket;
      break;

    case "minio":
      env["MINIO_ACCESS_KEY_ID"] = credentials.accessKeyId;
      env["MINIO_SECRET_ACCESS_KEY"] = credentials.secretAccessKey;
      env["MINIO_ENDPOINT"] = credentials.endpoint || "";
      env["MINIO_BUCKET"] = credentials.bucket;
      env["MINIO_REGION"] = credentials.region;
      break;

    case "neon":
      env["AWS_ACCESS_KEY_ID"] = credentials.accessKeyId;
      env["AWS_SECRET_ACCESS_KEY"] = credentials.secretAccessKey;
      env["AWS_ENDPOINT_URL_S3"] = credentials.endpoint || "";
      // Only when it was given: otherwise the region comes from the endpoint.
      if (credentials.region) env["AWS_REGION"] = credentials.region;
      env["NEON_STORAGE_BUCKET"] = credentials.bucket;
      break;

    case "gcs":
      env["GCS_ACCESS_KEY_ID"] = credentials.accessKeyId;
      env["GCS_SECRET_ACCESS_KEY"] = credentials.secretAccessKey;
      env["GCS_REGION"] = credentials.region;
      env["GCS_BUCKET"] = credentials.bucket;
      break;
  }

  return env;
}
