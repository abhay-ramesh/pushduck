#!/usr/bin/env node

import pkg from "../package.json";
import { Command, Option } from "commander";
import { addComponentCommand } from "./commands/add-component";
import { addRouteCommand, FILE_KINDS } from "./commands/add-route";
import { corsApplyCommand, corsCheckCommand } from "./commands/cors";
import { initCommand } from "./commands/init";
import { testCommand } from "./commands/test";
import { EXIT_USAGE, fail, setJson } from "./utils/output";
import { PROVIDER_TYPES } from "./utils/provider-setup";

/** Runs a command, and turns what it returns or throws into an exit code. */
function run<Args extends unknown[]>(
  command: (...args: Args) => Promise<number | void>,
) {
  return async (...args: Args) => {
    try {
      const code = await command(...args);
      if (typeof code === "number") process.exitCode = code;
    } catch (error) {
      fail(error);
    }
  };
}

const json = () =>
  new Option("--json", "Print the result as JSON on stdout; text on stderr");
const provider = (description: string) =>
  new Option("--provider <type>", description).choices(PROVIDER_TYPES);

/** Accepted and ignored, so scripts written for older versions still run. */
const verbose = () => new Option("--verbose").hideHelp();

const program = new Command();

program
  .name("pushduck")
  .description("Set up, check and extend pushduck file uploads")
  .version(pkg.version)
  // Subcommands inherit this, so it comes before them.
  .exitOverride((error) => process.exit(error.exitCode === 0 ? 0 : EXIT_USAGE))
  .hook("preAction", (_, command) => setJson(command.opts().json === true))
  .addHelpText(
    "after",
    `
Without a terminal, nothing is asked: commands use the defaults or say which
flag they need. Credentials are read from the environment, .env.local and .env.

Exit codes: 0 done, 1 it did not work, ${EXIT_USAGE} different arguments are needed.
Docs: https://pushduck.org/docs/api/cli`,
  );

program
  .command("init")
  .description("Add uploads to a Next.js app")
  .addOption(
    provider("Storage provider; detected from the environment if it is set up"),
  )
  .option("--bucket <name>", "Bucket name")
  .option("--region <region>", "Bucket region")
  .option("--endpoint <url>", "Storage endpoint (minio, neon)")
  .option("--account-id <id>", "Cloudflare account ID (cloudflare-r2)")
  .option("--api-path <path>", "Path of the upload API (default: /api/upload)")
  .addOption(
    new Option(
      "--examples <what>",
      "Example code to add (default: full)",
    ).choices(["full", "components", "none"]),
  )
  .option("--skip-examples", "Same as --examples none")
  .option("--create-bucket", "Create the bucket if it does not exist")
  .option("--skip-bucket", "Do not offer to create the bucket")
  .option(
    "--allow-origin <url...>",
    "Let browsers upload to the bucket from these origins",
  )
  .option("--skip-install", "Do not install packages")
  .option("--skip-agents", "Do not add a note for coding agents to AGENTS.md")
  .option("--force", "Overwrite files that have been edited")
  .option("-y, --yes", "Ask nothing; use the defaults")
  .option("--dry-run", "Show what would change, and change nothing")
  .addOption(verbose())
  .addOption(json())
  .addHelpText(
    "after",
    `
Values that are not known are left empty in .env.local and listed.

Example:
  npx @pushduck/cli@latest init --provider cloudflare-r2 --bucket uploads --yes`,
  )
  .action(run((options) => initCommand(options)));

program
  .command("test")
  .description("Check that browser uploads to the bucket will work")
  .option(
    "--origin <origins...>",
    "Where the app is served from (default: http://localhost:3000)",
  )
  .addOption(
    provider("Provider to test; detected from the environment by default"),
  )
  .addOption(json())
  .addOption(verbose())
  .addHelpText(
    "after",
    `
Writes a small file to the bucket, reads it back and deletes it, then checks
the bucket's CORS rules.`,
  )
  .action(run((options) => testCommand(options)));

const cors = program
  .command("cors")
  .description("Check or fix the bucket CORS rules browser uploads need");
const corsProvider = () =>
  provider("Provider to use; detected from the environment by default");

cors
  .command("check")
  .description(
    "Report whether browser uploads and downloads from each origin pass the bucket's CORS",
  )
  .requiredOption(
    "--origin <origins...>",
    "Origins the app is served from, e.g. http://localhost:3000 https://app.example.com",
  )
  .addOption(corsProvider())
  .addOption(json())
  .action(run((options) => corsCheckCommand(options)));

cors
  .command("apply")
  .description(
    "Add origins to the bucket's CORS rules, keeping the rules already there",
  )
  .requiredOption(
    "--origin <origins...>",
    "Origins to allow; one * is allowed, e.g. https://*.example.com",
  )
  .addOption(corsProvider())
  .option("-y, --yes", "Apply without asking for confirmation")
  .addOption(json())
  .action(run((options) => corsApplyCommand(options)));

program
  .command("add-route [name]")
  .description("Add a route to the app's upload router")
  .addOption(new Option("--type <type>", "Files it takes").choices(FILE_KINDS))
  .option("--max-size <size>", "Largest file, e.g. 5MB")
  .option("--max-files <count>", "Most files in one upload")
  .option("--accept <types...>", "MIME types, e.g. image/png application/pdf")
  .option("--file <path>", "File with the router; found by default")
  .option("--print", "Print the route instead of adding it")
  .addOption(json())
  .addHelpText(
    "after",
    `
Example:
  npx @pushduck/cli@latest add-route avatarUpload --type image --max-size 2MB --max-files 1`,
  )
  .action(run((name, options) => addRouteCommand(name, options)));

program
  .command("add [components...]")
  .description("Add UI components from the pushduck registry, through shadcn")
  .option("--registry <url>", "Custom registry URL")
  .option("--path <path>", "Installation path")
  .action(
    run((components, options) => addComponentCommand(components, options)),
  );

// Show help if no command provided
if (process.argv.length <= 2) {
  program.outputHelp();
} else {
  void program.parseAsync(process.argv);
}
