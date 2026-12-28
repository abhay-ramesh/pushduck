import { execa } from "execa";
import fs from "fs-extra";
import ora from "ora";
import path from "path";
import { CliError } from "./output";

export type PackageManager = "npm" | "yarn" | "pnpm" | "bun";

const LOCKFILES: ReadonlyArray<[string, PackageManager]> = [
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"],
  ["pnpm-lock.yaml", "pnpm"],
  ["yarn.lock", "yarn"],
  ["package-lock.json", "npm"],
];

/**
 * The package manager this project uses: the `packageManager` field, then the
 * lockfile, in the project or in the workspace root above it, where a monorepo
 * keeps both. Other folders above are skipped: a stray lockfile in a home
 * folder says nothing about this project.
 */
export async function detectPackageManager(
  cwd: string = process.cwd(),
): Promise<PackageManager> {
  const project = path.resolve(cwd);
  for (let dir = project; ; dir = path.dirname(dir)) {
    const pkg = await fs
      .readJson(path.join(dir, "package.json"))
      .catch(() => undefined);
    const isWorkspaceRoot =
      pkg?.workspaces !== undefined ||
      (await fs.pathExists(path.join(dir, "pnpm-workspace.yaml")));

    if (dir === project || isWorkspaceRoot) {
      const declared = /^(npm|yarn|pnpm|bun)@/.exec(pkg?.packageManager ?? "");
      if (declared) return declared[1] as PackageManager;
      for (const [file, manager] of LOCKFILES) {
        if (await fs.pathExists(path.join(dir, file))) return manager;
      }
    }
    if (dir === path.dirname(dir)) return "npm";
  }
}

/** The command that adds `packages`, as it would be typed. */
export function installCommand(
  manager: PackageManager,
  packages: readonly string[],
): string[] {
  return [manager, manager === "npm" ? "install" : "add", ...packages];
}

export async function installDependencies(
  manager: PackageManager,
  packages: readonly string[],
  cwd: string,
): Promise<void> {
  const [command, ...args] = installCommand(manager, packages);
  const spinner = ora(`Installing ${packages.join(", ")}...`).start();
  try {
    await execa(command, args, { cwd, stdin: "ignore" });
    spinner.succeed(`Installed ${packages.join(", ")}`);
  } catch (error) {
    spinner.fail(`Could not install ${packages.join(", ")}`);
    const { stderr } = error as { stderr?: string };
    throw new CliError(
      "INSTALL_FAILED",
      `The files were written, but \`${[command, ...args].join(" ")}\` failed.${stderr ? `\n${stderr.trim()}` : ""}`,
      { fix: `Run it yourself: ${[command, ...args].join(" ")}` },
    );
  }
}
