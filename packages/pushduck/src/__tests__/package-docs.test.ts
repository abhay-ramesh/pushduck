/**
 * @fileoverview The docs and the skill inside the published package.
 *
 * A coding agent reads them from `node_modules`, where nothing renders and a
 * dead link can't fall back to the website. They are made by
 * scripts/build-package-docs.ts, so these checks need a build and skip
 * without one.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "bun:test";

const PACKAGE = resolve(import.meta.dir, "../..");
const DOCS = join(PACKAGE, "dist/docs");
const pages = existsSync(DOCS)
  ? readdirSync(DOCS, { recursive: true, encoding: "utf8" }).filter((file) =>
      file.endsWith(".md"),
    )
  : [];

const read = (file: string) => readFileSync(join(DOCS, file), "utf8");
const links = (markdown: string) =>
  [...markdown.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]);
/** Without code, where JSX and links are examples. */
const prose = (markdown: string) =>
  markdown.replace(/^( *)(`{3,}).*?^\1\2/gms, "").replace(/`[^`\n]+`/g, "");

describe.skipIf(pages.length === 0)("docs in the package", () => {
  it("are indexed, every page once", () => {
    const indexed = links(read("llms.txt")).filter((url) =>
      /^(?!\.\.).*\.md$/.test(url),
    );
    expect(indexed.sort()).toEqual(pages.sort());
  });

  it("link only to pages that are there, or to the web", () => {
    const dead = ["llms.txt", ...pages].flatMap((file) =>
      links(prose(read(file)))
        .filter((url) => !/^(https?:|mailto:|#)/.test(url))
        .filter(
          (url) =>
            !existsSync(resolve(DOCS, dirname(file), url.replace(/#.*/, ""))),
        )
        .map((url) => `${file} → ${url}`),
    );
    expect(dead).toEqual([]);
  });

  it("have no components left in them", () => {
    const leftovers = pages.filter((file) =>
      /<\/?[A-Z]\w*[\s/>]|^import .* from /m.test(prose(read(file))),
    );
    expect(leftovers).toEqual([]);
  });

  it("come with the skill, and both are published", () => {
    const skill = "skills/pushduck/SKILL.md";
    expect(readFileSync(join(PACKAGE, skill), "utf8")).toBe(
      readFileSync(join(PACKAGE, "../..", skill), "utf8"),
    );
    const { files } = JSON.parse(
      readFileSync(join(PACKAGE, "package.json"), "utf8"),
    ) as { files: string[] };
    expect(files).toContain("skills/**/*");
    expect(files).toContain("dist/**/*");
  });
});
