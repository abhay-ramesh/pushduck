/**
 * @fileoverview Puts the docs and the setup skill inside the npm package.
 *
 * A coding agent's idea of an API comes from its training data, and the
 * website documents the newest version. What is in `node_modules` matches the
 * code that is installed, and needs no network.
 *
 *   packages/pushduck/dist/docs/llms.txt      an index, one line per page
 *   packages/pushduck/dist/docs/**\/*.md      the pages
 *   packages/pushduck/skills/pushduck/        the skill, where skill loaders
 *                                             (TanStack Intent) look for it
 *
 * Runs after the package's own build, which empties `dist`.
 */

import { Glob } from "bun";
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { llmsIndex, type IndexedPage } from "../docs/lib/llms-index";
import { plainMarkdown } from "../docs/lib/plain-markdown";

const ROOT = path.resolve(import.meta.dir, "..");
const CONTENT = path.join(ROOT, "docs/content/docs");
const PACKAGE = path.join(ROOT, "packages/pushduck");
const OUT = path.join(PACKAGE, "dist/docs");
const SITE = "https://pushduck.org";

/** Pages that do not help someone who has the package installed. */
const LEFT_OUT = new Set([
  "index",
  "ai-integration",
  "comparisons",
  "examples",
  "philosophy",
  "roadmap",
  // Servers in other languages, which are not in this package.
  "protocol",
  "integrations/golang",
  "integrations/python",
]);

const names = [...new Glob("**/*.mdx").scanSync(CONTENT)]
  .map((file) => file.replaceAll("\\", "/").replace(/\.mdx$/, ""))
  .filter((name) => !LEFT_OUT.has(name))
  .sort();
const shipped = new Set(names);

/** The page a site path is written to, or `undefined` when it isn't shipped. */
function pageAt(sitePath: string): string | undefined {
  const name = sitePath.replace(/^\/docs\/?/, "").replace(/\/$/, "");
  return [name, `${name}/index`].find((candidate) => shipped.has(candidate));
}

/** Links between shipped pages work on disk; the rest go to the website. */
function linkFrom(name: string) {
  return (url: string): string => {
    if (!url.startsWith("/")) return url;
    const [, pathname, hash] = /^([^#]*)(#.*)?$/.exec(url)!;
    const target = pathname.startsWith("/docs") ? pageAt(pathname) : undefined;
    if (!target) return `${SITE}${url}`;
    const relative = path.posix.relative(path.posix.dirname(name), target);
    return `${relative}.md${hash ?? ""}`;
  };
}

await rm(OUT, { recursive: true, force: true });
const pages: Array<IndexedPage & { name: string }> = [];
for (const name of names) {
  const mdx = await Bun.file(path.join(CONTENT, `${name}.mdx`)).text();
  const page = plainMarkdown(mdx, { link: linkFrom(name) });
  await Bun.write(path.join(OUT, `${name}.md`), page.markdown);
  pages.push({
    name,
    slugs: name.replace(/(^|\/)index$/, "").split("/"),
    title: page.title,
    description: page.description,
  });
}

const { version } = await Bun.file(path.join(PACKAGE, "package.json")).json();
await Bun.write(
  path.join(OUT, "llms.txt"),
  `# pushduck ${version}

> The docs for the installed version. Read the pages for what you are changing before writing code: this version may differ from what you remember, and from the website.

Setting pushduck up in a project for the first time? Follow [the skill](../../skills/pushduck/SKILL.md), which covers every step in order.

${llmsIndex(pages, ({ name }) => `${name}.md`)}
`,
);

const SKILLS = path.join(PACKAGE, "skills");
await rm(SKILLS, { recursive: true, force: true });
await mkdir(SKILLS, { recursive: true });
await cp(path.join(ROOT, "skills/pushduck"), path.join(SKILLS, "pushduck"), {
  recursive: true,
});

console.log(`${pages.length} docs pages and the skill added to the package`);
