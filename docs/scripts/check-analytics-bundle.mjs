#!/usr/bin/env node
/**
 * Fails the build when PostHog is configured but its init never reached the
 * client bundle.
 *
 * Next.js loads `instrumentation-client.ts` or `.js`. Ours was once `.tsx`,
 * which webpack picked up and Turbopack silently ignored: every
 * `posthog.capture` on the site went nowhere for eighteen months, while the
 * library shipped, the key was set on Vercel, and the build succeeded. This
 * turns that into a failed deploy.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

// Read .env files exactly as `next build` did, so a local build is checked
// too, not only Vercel's, where the variables are already in the environment.
const require = createRequire(import.meta.url);
const { loadEnvConfig } = require(
  require.resolve("@next/env", {
    paths: [require.resolve("next/package.json")],
  }),
);
loadEnvConfig(process.cwd());

const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
if (!key) {
  console.log(
    "[analytics] NEXT_PUBLIC_POSTHOG_KEY not set; skipping bundle check.",
  );
  process.exit(0);
}

const STATIC = join(process.cwd(), ".next", "static");

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (name.endsWith(".js")) yield path;
  }
}

for (const file of files(STATIC)) {
  if (readFileSync(file, "utf8").includes(key)) {
    console.log(
      `[analytics] posthog.init found in ${file.slice(STATIC.length + 1)}`,
    );
    process.exit(0);
  }
}

console.error(
  "[analytics] NEXT_PUBLIC_POSTHOG_KEY is set but appears in no client chunk.\n" +
    "instrumentation-client.ts was not bundled, so the site would record nothing.",
);
process.exit(1);
