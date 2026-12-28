/**
 * @fileoverview `pushduck add-route` — adds a route to the app's upload router.
 */

import chalk from "chalk";
import fs from "fs-extra";
import inquirer from "inquirer";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { canPrompt, CliError, emit, EXIT_USAGE, say } from "../utils/output";

export const FILE_KINDS = ["image", "document", "file"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export interface AddRouteOptions {
  type?: FileKind;
  maxSize?: string;
  maxFiles?: string;
  accept?: string[];
  file?: string;
  print?: boolean;
}

const DEFAULTS: Record<FileKind, { maxSize: string; accept?: string[] }> = {
  image: { maxSize: "5MB" },
  document: {
    maxSize: "10MB",
    accept: ["application/pdf", "application/msword", "text/plain"],
  },
  file: { maxSize: "50MB" },
};

export async function addRouteCommand(
  name: string | undefined,
  options: AddRouteOptions = {},
): Promise<number> {
  const routeName = name ?? (await askName());
  const problem = nameProblem(routeName);
  if (problem) throw usage("INVALID_ROUTE_NAME", problem);
  const kind = options.type ?? (await askKind());
  const limits = checkLimits(options);

  if (options.print) {
    const route = generateRouteConfig(routeName, kind, limits);
    say(route);
    emit({ ok: true, route });
    return 0;
  }

  const file = options.file ?? (await findRouter());
  const source = await fs.readFile(file, "utf8").catch(() => {
    throw usage("FILE_NOT_FOUND", `Could not read ${file}.`);
  });
  const updated = insertRoute(source, routeName, kind, limits);
  if (updated === undefined) {
    throw new CliError(
      "ROUTER_NOT_FOUND",
      `${file} has no \`….createRouter({\` to add a route to.`,
      { fix: "Pass --file with the file that has it, or --print." },
    );
  }
  await fs.writeFile(file, updated);

  say(chalk.green(`Added ${routeName} to ${file}`));
  say(`In a component: const { uploadFiles, files } = upload.${routeName}();`);
  emit({ ok: true, file, route: routeName });
  return 0;
}

function usage(code: string, message: string, fix?: string): CliError {
  return new CliError(code, message, { exitCode: EXIT_USAGE, fix });
}

function nameProblem(name: string): string | undefined {
  return /^[a-zA-Z][a-zA-Z0-9]*$/.test(name)
    ? undefined
    : `"${name}" is not a route name. Use letters and digits, e.g. avatarUpload.`;
}

type Limits = Pick<AddRouteOptions, "maxSize" | "accept"> & {
  maxFiles?: number;
};

function checkLimits(options: AddRouteOptions): Limits {
  const { maxSize, accept } = options;
  if (maxSize !== undefined && !/^\d+(\.\d+)?(B|KB|MB|GB|TB)$/i.test(maxSize)) {
    throw usage("INVALID_SIZE", `"${maxSize}" is not a size. Use e.g. 5MB.`);
  }
  const maxFiles =
    options.maxFiles === undefined ? undefined : Number(options.maxFiles);
  if (maxFiles !== undefined && !(Number.isInteger(maxFiles) && maxFiles > 0)) {
    throw usage(
      "INVALID_MAX_FILES",
      `"${options.maxFiles}" is not a number of files.`,
    );
  }
  return { maxSize, accept, maxFiles };
}

async function askName(): Promise<string> {
  if (!canPrompt()) {
    throw usage(
      "NAME_REQUIRED",
      "The route needs a name.",
      "Usage: npx @pushduck/cli@latest add-route avatarUpload --type image",
    );
  }
  const { name } = await inquirer.prompt<{ name: string }>([
    {
      type: "input",
      name: "name",
      message: 'Route name (e.g. "avatarUpload"):',
      validate: (input: string) => nameProblem(input) ?? true,
    },
  ]);
  return name;
}

async function askKind(): Promise<FileKind> {
  if (!canPrompt()) {
    throw usage(
      "TYPE_REQUIRED",
      "Which files does the route take?",
      `Pass --type with one of: ${FILE_KINDS.join(", ")}`,
    );
  }
  const { kind } = await inquirer.prompt<{ kind: FileKind }>([
    {
      type: "list",
      name: "kind",
      message: "Which files does the route take?",
      choices: [
        { name: "Images", value: "image" },
        { name: "Documents (.pdf, .doc, .txt)", value: "document" },
        { name: "Any file", value: "file" },
      ],
    },
  ]);
  return kind;
}

/** For a router without the `requireUser()` that `init` writes. */
const PLACEHOLDER_SIGN_IN = `.middleware(async () => {
      // Replace this with your own sign-in check, and throw to refuse.
      if (process.env.NODE_ENV === "production") {
        throw new Error("Uploads need a sign-in check");
      }
      return { userId: "demo-user" };
    })`;
const SHARED_SIGN_IN =
  ".middleware(async () => ({ userId: (await requireUser()).id }))";

/** The route as source, on one property, indented for a router literal. */
export function generateRouteConfig(
  routeName: string,
  kind: FileKind,
  limits: Limits = {},
  builder = "upload",
  signIn = PLACEHOLDER_SIGN_IN,
): string {
  const accept = limits.accept ?? DEFAULTS[kind].accept;
  const calls = [
    kind === "image" ? ".image()" : ".file()",
    `.maxSize(${JSON.stringify(limits.maxSize ?? DEFAULTS[kind].maxSize)})`,
    ...(limits.maxFiles ? [`.maxFiles(${limits.maxFiles})`] : []),
    ...(accept
      ? [`.accept([${accept.map((type) => JSON.stringify(type)).join(", ")}])`]
      : []),
    signIn,
    `.paths({ prefix: ({ metadata }) => \`users/\${metadata.userId}\`, name: "unique" })`,
  ];
  return `  ${routeName}: ${builder}\n${calls.map((call) => `    ${call}`).join("\n")},`;
}

const ROUTER = /(\w+)\s*\.createRouter\(\s*\{/;

/**
 * `source` with the route first in its router, or `undefined` when it has no
 * router literal. First, so nothing about the routes after it matters: not a
 * trailing comma, not a comment.
 */
export function insertRoute(
  source: string,
  routeName: string,
  kind: FileKind,
  limits: Limits = {},
): string | undefined {
  const router = ROUTER.exec(source);
  if (!router) return undefined;

  const start = router.index + router[0].length;
  if (new RegExp(`^\\s*${routeName}\\s*:`, "m").test(source.slice(start))) {
    throw new CliError(
      "ROUTE_EXISTS",
      `The router already has a route named ${routeName}.`,
    );
  }
  const route = generateRouteConfig(
    routeName,
    kind,
    limits,
    router[1],
    /\bfunction requireUser\(/.test(source)
      ? SHARED_SIGN_IN
      : PLACEHOLDER_SIGN_IN,
  );
  return `${source.slice(0, start)}\n${route}\n${source.slice(start).replace(/^\n/, "")}`;
}

const SOURCE_ROOTS = ["app", "pages", "lib", "server", "src"];

/** The one file in the app that builds an upload router. */
async function findRouter(): Promise<string> {
  const candidates: string[] = [];
  for (const root of SOURCE_ROOTS) {
    const entries = await readdir(root, { recursive: true }).catch(() => []);
    for (const entry of entries) {
      const file = path.join(root, entry);
      if (!/\.[jt]sx?$/.test(file) || file.includes("node_modules")) continue;
      const source = await fs.readFile(file, "utf8").catch(() => "");
      if (source.includes("upload") && ROUTER.test(source)) {
        candidates.push(file);
      }
    }
  }

  if (candidates.length === 1) return candidates[0];
  if (candidates.length === 0) {
    throw new CliError(
      "ROUTER_NOT_FOUND",
      `No upload router found in ${SOURCE_ROOTS.join(", ")}.`,
      {
        fix: "Create one with: npx @pushduck/cli@latest init. Or pass --file, or --print to get the code.",
      },
    );
  }
  throw new CliError(
    "ROUTER_AMBIGUOUS",
    `More than one file has a router: ${candidates.join(", ")}.`,
    {
      exitCode: EXIT_USAGE,
      fix: "Pass --file with the one to change.",
      details: { choices: candidates },
    },
  );
}
