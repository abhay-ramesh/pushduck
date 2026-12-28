/**
 * @fileoverview How commands talk: to a person at a terminal, or to a script
 * or coding agent that has none.
 *
 * - Text goes to stdout. With `--json` it goes to stderr instead, and stdout
 *   carries exactly one JSON document, so `pushduck … --json | jq` works.
 * - A question is asked only when someone can answer it. Otherwise the command
 *   stops with a {@link CliError} that names the flag to pass.
 * - Exit codes: 0 done, 1 it did not work, 2 the command needs different
 *   arguments.
 */

import chalk from "chalk";

/**
 * How to run this CLI, for the commands it suggests. Not `pushduck`, which is
 * only there when it is installed, and not without `@latest`, which lets npx
 * run an old copy from its cache.
 */
export const CLI = "npx @pushduck/cli@latest";

let json = false;

export function setJson(value: boolean): void {
  json = value;
}

/** Text for whoever is reading. */
export function say(line = ""): void {
  if (json) console.error(line);
  else console.log(line);
}

/** The command's result, for `--json`. Prints nothing without it. */
export function emit(result: Record<string, unknown>): void {
  if (json) console.log(JSON.stringify(result, null, 2));
}

/** Whether a question would reach a person. */
export function canPrompt(options: { yes?: boolean } = {}): boolean {
  return Boolean(
    !options.yes && !json && process.stdin.isTTY && process.stdout.isTTY,
  );
}

export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;

/** A failure with a known way out of it. */
export class CliError extends Error {
  /** Stable identifier for scripts. */
  readonly code: string;
  /** What to do about it: a command or flag where there is one. */
  readonly fix?: string;
  readonly exitCode: number;
  /** Extra fields for `--json`. */
  readonly details: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    options: {
      fix?: string;
      exitCode?: number;
      details?: Record<string, unknown>;
    } = {},
  ) {
    super(message);
    this.name = "CliError";
    this.code = code;
    this.fix = options.fix;
    this.exitCode = options.exitCode ?? EXIT_FAILED;
    this.details = options.details ?? {};
  }
}

/** Reports a failure and sets the exit code. */
export function fail(error: unknown): void {
  // Ctrl+C in a prompt: the person chose to stop, and knows it.
  if ((error as { name?: string } | undefined)?.name === "ExitPromptError") {
    console.error("Cancelled.");
    process.exitCode = 130;
    return;
  }

  const known = error instanceof CliError ? error : undefined;
  const message = error instanceof Error ? error.message : String(error);

  console.error(chalk.red(`Error: ${message}`));
  if (known?.fix) console.error(known.fix);
  emit({
    ok: false,
    error: {
      code: known?.code ?? "UNEXPECTED",
      message,
      ...(known?.fix ? { fix: known.fix } : {}),
      ...known?.details,
    },
  });
  process.exitCode = known?.exitCode ?? EXIT_FAILED;
}
