/**
 * Checks that every pushduck.org link we ship leads somewhere.
 *
 * An error's `type`, a link the CLI prints and a link in a doc comment are
 * where a person or a coding agent goes when something has already failed. For
 * the whole of 0.8 every error linked to a page that did not exist, and
 * nothing noticed, because no test follows a URL.
 *
 * It also holds every command that runs the CLI to `@latest`: without it, npx
 * runs whatever version it has in its cache, however old.
 *
 * Works from the files, not the network, so it needs no deploy.
 *
 *   bun scripts/check-docs-links.ts
 */
import { Glob } from "bun";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  errorTypeUri,
  UPLOAD_ERROR_CODES,
  type UploadErrorCode,
} from "../packages/pushduck/src/core/errors";

const ROOT = join(import.meta.dir, "..");
const DOCS = join(ROOT, "docs/content/docs");
const SITE = "https://pushduck.org";

/** Everything published, plus the docs themselves. */
const SOURCES = [
  "README.md",
  "packages/*/README.md",
  "packages/*/src/**/*.{ts,tsx}",
  "packages/ui/registry/**/*.{ts,tsx}",
  "packages/pushduck-py/pushduck/**/*.py",
  "packages/pushduck-go/pushduck/**/*.go",
  "skills/**/*.md",
  "docs/content/docs/**/*.mdx",
];

/** Paths outside /docs that the site serves. */
const PAGES = [
  /^$/,
  /^discord$/,
  /^(skill\.md|llms\.txt|llms-full\.txt|sitemap\.xml|banner\.png)$/,
  /^\.well-known\/agent-skills\/index\.json$/,
  /^r(\/|$)/,
];

function exists(path: string): boolean {
  const clean = path
    .replace(/[?#].*$/, "")
    .replace(/^\/|\/$/g, "")
    // Documented redirect, see docs/next.config.mjs.
    .replace(/^errors(?=\/|$)/, "docs/errors");
  if (clean !== "docs" && !clean.startsWith("docs/"))
    return PAGES.some((page) => page.test(clean));
  const slug = clean.replace(/^docs\/?/, "").replace(/\.mdx?$/, "");
  return [`${slug}.mdx`, join(slug, "index.mdx")].some((file) =>
    existsSync(join(DOCS, file)),
  );
}

const problems: string[] = [];
let links = 0;

for (const pattern of SOURCES) {
  for await (const file of new Glob(pattern).scan(ROOT)) {
    if (/node_modules|__tests__|\.test\.|\/dist\//.test(file)) continue;
    const text = await Bun.file(join(ROOT, file)).text();
    const found = [
      ...text.matchAll(/https:\/\/pushduck\.org([^\s"'`<>)}\],\\]*)/g),
      ...(file.endsWith(".mdx")
        ? text.matchAll(/(?:\]\(|href=")(\/(?:docs|errors)[^\s")]*)/g)
        : []),
    ];
    for (const match of text.matchAll(/npx @pushduck\/cli(?!@latest)/g)) {
      const line = text.slice(0, match.index).split("\n").length;
      problems.push(`${file}:${line}  npx @pushduck/cli needs @latest`);
    }
    for (const match of found) {
      const path = match[1].replace(/[.:;]+$/, "");
      // Written to be completed: `${base}/docs/x`, `/docs/integrations/<name>`,
      // and the prefix that error URIs are built from.
      const next = text[match.index + match[0].length];
      if (next === "<" || next === "$" || /\[|\{|\*/.test(path + (next ?? "")))
        continue;
      if (path === "/errors/") continue;
      links++;
      if (exists(path)) continue;
      const line = text.slice(0, match.index).split("\n").length;
      problems.push(`${file}:${line}  ${path} does not exist`);
    }
  }
}

for (const code of Object.keys(UPLOAD_ERROR_CODES) as UploadErrorCode[]) {
  links++;
  const path = errorTypeUri(code).slice(SITE.length);
  if (!exists(path)) problems.push(`${code} has no page at ${path}`);
}

if (links < 100) {
  console.error(`Only ${links} links found; the pattern must be broken.`);
  process.exit(1);
}

for (const problem of problems) console.error(problem);
console.log(`${links} links checked, ${problems.length} problems`);
process.exit(problems.length > 0 ? 1 : 0);
