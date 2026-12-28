/**
 * @fileoverview `pushduck init` — adds uploads to a Next.js app.
 *
 * It decides everything first (flags, then the environment, then questions if
 * someone is there to answer), turns that into a plan of file changes, and
 * only then acts. `--dry-run` stops at the plan. With no terminal it never
 * waits for an answer: it uses the default, or names the flag it needs.
 */

import chalk from "chalk";
import inquirer from "inquirer";
import { applyCors, type CorsApplied } from "./cors";
import { canPrompt, CliError, emit, EXIT_USAGE, say } from "../utils/output";
import { installDependencies } from "../utils/package-manager";
import {
  detectProject,
  formatProjectInfo,
  type ProjectInfo,
} from "../utils/project-detector";
import {
  completeCredentials,
  createS3Bucket,
  detectExistingCredentials,
  loadProjectEnv,
  missingEnv,
  PROVIDER_DOCS,
  selectProvider,
  testConnection,
  type ConnectionResult,
  type ProviderCredentials,
  type ProviderType,
} from "../utils/provider-setup";
import {
  planFiles,
  writePlan,
  type Examples,
  type PlannedFile,
} from "../utils/simple-file-generator";

export interface InitOptions {
  provider?: ProviderType;
  bucket?: string;
  region?: string;
  endpoint?: string;
  accountId?: string;
  apiPath?: string;
  examples?: Examples;
  skipExamples?: boolean;
  createBucket?: boolean;
  skipBucket?: boolean;
  allowOrigin?: string[];
  skipInstall?: boolean;
  skipAgents?: boolean;
  dryRun?: boolean;
  force?: boolean;
  yes?: boolean;
}

export async function initCommand(options: InitOptions = {}): Promise<number> {
  const project = await detectProject();
  if (project.framework !== "nextjs") throw unsupported(project);
  formatProjectInfo(project).forEach((line) => say(line));

  // Decide
  loadProjectEnv();
  const provider = await selectProvider(options);
  const credentials = await completeCredentials(
    provider,
    withFlags(await detectExistingCredentials(provider), options),
    options,
  );
  const apiPath = await chooseApiPath(options, project);
  const examples = await chooseExamples(options);
  const missing = missingEnv(credentials, provider);
  const createBucket = await chooseBucketCreation(options, missing);

  const files = await planFiles({
    projectInfo: project,
    provider,
    credentials,
    apiPath,
    examples,
    skipAgents: options.skipAgents,
  });
  const packages = [
    "pushduck",
    ...(examples === "none" ? [] : ["react-dropzone"]),
  ].filter((name) => !project.installed.includes(name));

  const summary = {
    provider,
    apiPath,
    files: files.map(({ path, action }) => ({ path, action })),
    install: options.skipInstall ? [] : packages,
    missingEnv: missing,
  };

  // Show
  say(options.dryRun ? "\nWould change:" : "\nFiles:");
  files.forEach((file) => say(`  ${file.action.padEnd(9)}  ${file.path}`));
  if (summary.install.length > 0) {
    say(`  ${"install".padEnd(9)}  ${summary.install.join(", ")}`);
  }
  if (options.dryRun) {
    if (createBucket) say(`  ${"bucket".padEnd(9)}  ${credentials.bucket}`);
    const needsForce = editedFiles(files).length > 0 && !options.force;
    if (needsForce) {
      say(
        "\nFiles marked overwrite were edited: replacing them takes --force.",
      );
    }
    say("\nNothing was changed.");
    emit({ ok: true, dryRun: true, ...summary, createBucket, needsForce });
    return 0;
  }

  // Act
  await confirmOverwrites(files, options);
  await writePlan(project.rootDir, files);
  if (summary.install.length > 0) {
    await installDependencies(
      project.packageManager,
      summary.install,
      project.rootDir,
    );
  }
  const bucket = createBucket
    ? await createS3Bucket(credentials, provider)
    : undefined;
  const connection =
    missing.length > 0 || bucket?.ok === false
      ? undefined
      : await testConnection(credentials, provider);

  const cors = connection?.ok
    ? await allowBrowser(options, provider, credentials)
    : undefined;

  // Report
  const next = nextSteps({
    project,
    provider,
    route: files[0].path,
    origins: options.allowOrigin ?? [DEV_ORIGIN],
    cors,
    missing,
    examples,
    bucket,
    connection,
  });
  say(chalk.green("\nUploads are set up."));
  say("\nNext:");
  next.forEach((step, index) => say(`  ${index + 1}. ${step}`));
  emit({
    ok: true,
    ...summary,
    ...(bucket ? { bucket } : {}),
    ...(connection ? { connection } : {}),
    ...(cors ? { cors } : {}),
    next,
  });
  return 0;
}

// ========================================
// Decisions
// ========================================

function withFlags(
  found: Partial<ProviderCredentials>,
  flags: InitOptions,
): Partial<ProviderCredentials> {
  return {
    ...found,
    bucket: flags.bucket ?? found.bucket,
    region: flags.region ?? found.region,
    endpoint: flags.endpoint ?? found.endpoint,
    accountId: flags.accountId ?? found.accountId,
  };
}

const DEFAULT_API_PATH = "/api/upload";

/** `undefined` when the path can hold the route, else what is wrong with it. */
function apiPathProblem(
  apiPath: string,
  { router }: Pick<ProjectInfo, "router">,
): string | undefined {
  if (!/^(\/[\w-]+)+$/.test(apiPath)) {
    return `"${apiPath}" is not a route path. Use one like ${DEFAULT_API_PATH}.`;
  }
  // Only pages/api is server code; elsewhere the file would be a page.
  if (router === "pages" && !apiPath.startsWith("/api/")) {
    return `"${apiPath}" must start with /api/ in the Pages Router.`;
  }
  return undefined;
}

async function chooseApiPath(
  options: InitOptions,
  project: ProjectInfo,
): Promise<string> {
  let apiPath = options.apiPath;
  if (apiPath === undefined) {
    if (!canPrompt(options)) return DEFAULT_API_PATH;
    ({ apiPath } = await inquirer.prompt<{ apiPath: string }>([
      {
        type: "input",
        name: "apiPath",
        message: "Path of the upload API:",
        default: DEFAULT_API_PATH,
        validate: (input: string) => apiPathProblem(input, project) ?? true,
      },
    ]));
  }
  const problem = apiPathProblem(apiPath, project);
  if (problem) {
    throw new CliError("INVALID_API_PATH", problem, { exitCode: EXIT_USAGE });
  }
  return apiPath;
}

async function chooseExamples(options: InitOptions): Promise<Examples> {
  if (options.skipExamples) return "none";
  if (options.examples) return options.examples;
  if (!canPrompt(options)) return "full";

  const { examples } = await inquirer.prompt<{ examples: Examples }>([
    {
      type: "list",
      name: "examples",
      message: "Add an example?",
      choices: [
        { name: "An upload page and its components", value: "full" },
        { name: "Only the components", value: "components" },
        { name: "No", value: "none" },
      ],
      default: "full",
    },
  ]);
  return examples;
}

/** Creating a bucket changes someone's account, so it is never a default. */
async function chooseBucketCreation(
  options: InitOptions,
  missing: readonly string[],
): Promise<boolean> {
  if (options.skipBucket) return false;
  if (options.createBucket) {
    if (missing.length === 0) return true;
    throw new CliError(
      "CREDENTIALS_MISSING",
      `--create-bucket needs values for ${missing.join(", ")}.`,
      {
        fix: "Set them in the environment or .env.local, or leave out --create-bucket.",
        details: { missingEnv: missing },
      },
    );
  }
  if (missing.length > 0 || !canPrompt(options)) return false;

  const { create } = await inquirer.prompt<{ create: boolean }>([
    {
      type: "confirm",
      name: "create",
      message: "Create the bucket if it does not exist?",
      default: false,
    },
  ]);
  return create;
}

const DEV_ORIGIN = "http://localhost:3000";

type CorsOutcome = CorsApplied | { applied: false; reason: string };

/**
 * Lets browsers upload to the bucket, the step without which a correct setup
 * fails on its first file. It changes the bucket, so it takes the flag, or
 * someone who has seen the new rules and agreed.
 *
 * Keys for an app often may not change bucket settings. The files are written
 * by now, so that becomes a step to do by hand, not a failure.
 */
async function allowBrowser(
  options: InitOptions,
  provider: ProviderType,
  credentials: ProviderCredentials,
): Promise<CorsOutcome | undefined> {
  if (!options.allowOrigin && !canPrompt(options)) return undefined;
  const origin = options.allowOrigin ?? [DEV_ORIGIN];

  say(
    `\nBrowsers need the bucket's permission to upload from ${origin.join(", ")}.`,
  );
  try {
    return await applyCors({
      origin,
      provider,
      credentials,
      yes: options.allowOrigin !== undefined,
    });
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    say(chalk.yellow(error.message));
    if (error.fix) say(chalk.gray(error.fix));
    return { applied: false, reason: error.message };
  }
}

/** Files already there with other content than we would write. */
const editedFiles = (files: readonly PlannedFile[]): string[] =>
  files.filter(({ action }) => action === "overwrite").map(({ path }) => path);

async function confirmOverwrites(
  files: readonly PlannedFile[],
  options: InitOptions,
): Promise<void> {
  const edited = editedFiles(files);
  if (edited.length === 0 || options.force) return;

  if (canPrompt(options)) {
    const { overwrite } = await inquirer.prompt<{ overwrite: boolean }>([
      {
        type: "confirm",
        name: "overwrite",
        message: `Overwrite ${edited.join(", ")}?`,
        default: false,
      },
    ]);
    if (overwrite) return;
  }
  throw new CliError(
    "FILES_EXIST",
    `Nothing was changed: ${edited.join(", ")} already exist${edited.length === 1 ? "s" : ""} with different content.`,
    {
      fix: "Pass --force to overwrite. To add a route to an existing setup, use: npx @pushduck/cli@latest add-route <name>",
      details: { files: edited },
    },
  );
}

// ========================================
// What to say
// ========================================

function unsupported(project: ProjectInfo): CliError {
  const name = {
    nextjs: "Next.js",
    react: "React without Next.js",
    vue: "Vue",
    svelte: "Svelte",
    unknown: "a framework this command does not recognise",
  }[project.framework];
  return new CliError(
    "UNSUPPORTED_FRAMEWORK",
    `\`pushduck init\` sets up Next.js apps, and this one uses ${name}. The library itself works here.`,
    {
      fix: [
        "Set it up by hand: https://pushduck.org/docs/quick-start",
        "Other frameworks:  https://pushduck.org/docs/integrations",
        "For a coding agent: https://pushduck.org/skill.md",
      ].join("\n"),
    },
  );
}

function nextSteps(setup: {
  project: ProjectInfo;
  provider: ProviderType;
  /** The file with the routes. */
  route: string;
  origins: readonly string[];
  missing: readonly string[];
  examples: Examples;
  cors?: CorsOutcome;
  bucket?: ConnectionResult;
  connection?: ConnectionResult;
}): string[] {
  const { project, provider, missing, examples, bucket, connection, cors } =
    setup;
  const failure = [bucket, connection].find((result) => result?.ok === false);
  const steps: string[] = [];

  if (missing.length > 0) {
    steps.push(
      `Fill in ${missing.join(", ")} in .env.local. Where to find them: ${PROVIDER_DOCS[provider]}`,
    );
  }
  if (failure && !failure.ok) {
    steps.push(`Fix the storage: ${failure.reason}`);
  }
  if (missing.length > 0 || failure) {
    steps.push("Check it: npx @pushduck/cli@latest test");
  }
  if (!cors?.applied) {
    steps.push(
      `Let the browser upload to the bucket: npx @pushduck/cli@latest cors apply --origin ${setup.origins.join(" ")}`,
    );
  }
  const dev = `${project.packageManager}${project.packageManager === "npm" ? " run" : ""} dev`;
  steps.push(
    examples === "full"
      ? `Run ${dev} and open /upload.`
      : `Call upload.imageUpload() from lib/upload-client in a component, and run ${dev}.`,
    `Before you deploy, put your sign-in check in requireUser() in ${setup.route}: until then, uploads are refused in production. Then allow your site: npx @pushduck/cli@latest cors apply --origin https://your-site.com`,
  );
  return steps;
}
