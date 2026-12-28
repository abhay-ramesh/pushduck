import chalk from "chalk";
import { detect } from "detect-package-manager";
import { execa } from "execa";
import inquirer from "inquirer";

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
const RUNNERS: Record<string, string[]> = {
  npm: ["npx", "--yes"],
  pnpm: ["pnpm", "dlx"],
  yarn: ["yarn", "dlx"],
  bun: ["bunx"],
};

/**
 * `pushduck add [component]`.
 *
 * The registry is a standard shadcn one, so the shadcn CLI installs from it:
 * it resolves the project's aliases, installs the npm dependencies, adds the
 * shadcn components ours build on, and creates `components.json` when the
 * project has none.
 */
export async function addComponentCommand(
  component: string | undefined,
  options: AddOptions = {},
): Promise<void> {
  const registry = (options.registry ?? REGISTRY_URL).replace(/\/+$/, "");
  const name = component ?? (await pickComponent(registry));

  const packageManager = await detect().catch(() => "npm");
  const [runner, ...runnerArgs] = RUNNERS[packageManager] ?? RUNNERS.npm;
  const args = ["shadcn@latest", "add", `${registry}/${name}.json`];
  if (options.path) args.push("--path", options.path);

  // shadcn prints its own progress and errors, and may ask questions.
  const { exitCode } = await execa(runner, [...runnerArgs, ...args], {
    stdio: "inherit",
    reject: false,
  });
  if (exitCode !== 0) {
    console.error(chalk.red(`Could not add ${name}.`));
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
