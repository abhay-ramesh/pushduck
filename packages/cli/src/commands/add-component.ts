import chalk from "chalk";
import { execa } from "execa";
import inquirer from "inquirer";
import { existsSync } from "node:fs";
import { canPrompt, CliError, EXIT_USAGE } from "../utils/output";
import {
  detectPackageManager,
  type PackageManager,
} from "../utils/package-manager";

const REGISTRY_URL = "https://pushduck.org/r";

export interface AddOptions {
  /** Where the registry is served, for a fork or a local build. */
  registry?: string;
  /** Where to put the component, instead of the `ui` alias. */
  path?: string;
}

interface RegistryIndex {
  items: Array<{ name: string; title?: string; description?: string }>;
}

/** How each package manager runs a package without installing it. */
const RUNNERS: Record<PackageManager, string[]> = {
  npm: ["npx", "--yes"],
  pnpm: ["pnpm", "dlx"],
  yarn: ["yarn", "dlx"],
  bun: ["bunx"],
};

/**
 * `pushduck add [components...]`.
 *
 * The registry is a standard shadcn one, so the shadcn CLI installs from it:
 * it resolves the project's aliases, installs the npm dependencies, adds the
 * shadcn components ours build on, and creates `components.json` when the
 * project has none.
 */
export async function addComponentCommand(
  components: readonly string[],
  options: AddOptions = {},
): Promise<void> {
  const registry = (options.registry ?? REGISTRY_URL).replace(/\/+$/, "");
  const names =
    components.length > 0 ? components : [await pickComponent(registry)];

  // shadcn asks before creating this, --yes or not, then exits 0 without
  // having added anything. Creating it also restyles the app, so it is not
  // done here unasked.
  if (!canPrompt() && !existsSync("components.json")) {
    throw new CliError(
      "SHADCN_NOT_SET_UP",
      "Nothing was added: components are installed through shadcn, and this project has no components.json.",
      {
        exitCode: EXIT_USAGE,
        fix: "Set shadcn up first: npx shadcn@latest init --defaults\nWithout shadcn, get plain components from: npx @pushduck/cli@latest init --examples components",
      },
    );
  }

  const [runner, ...runnerArgs] = RUNNERS[await detectPackageManager()];
  const args = [
    "shadcn@latest",
    "add",
    ...(canPrompt() ? [] : ["--yes"]),
    ...names.map((name) => `${registry}/${name}.json`),
  ];
  if (options.path) args.push("--path", options.path);

  // shadcn prints its own progress and errors, and may ask questions.
  const { exitCode } = await execa(runner, [...runnerArgs, ...args], {
    stdio: "inherit",
    reject: false,
  });
  if (exitCode !== 0) {
    console.error(chalk.red(`Could not add ${names.join(", ")}.`));
    process.exitCode = 1;
  }
}

async function pickComponent(registry: string): Promise<string> {
  const url = `${registry}/index.json`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Could not list components: ${url} returned ${response.status}`,
    );
  }
  const { items } = (await response.json()) as RegistryIndex;

  if (!canPrompt()) {
    const names = items.map((item) => item.name);
    throw new CliError("COMPONENT_REQUIRED", "Which component?", {
      exitCode: EXIT_USAGE,
      fix: `Name one of: ${names.join(", ")}`,
      details: { choices: names },
    });
  }

  const { name } = await inquirer.prompt<{ name: string }>([
    {
      type: "list",
      name: "name",
      message: "Which component would you like to add?",
      choices: items.map((item) => ({
        name: `${item.title ?? item.name} - ${item.description ?? ""}`,
        value: item.name,
      })),
    },
  ]);
  return name;
}
