/**
 * @fileoverview The llms.txt index (https://llmstxt.org): one line per docs
 * page, in reading order. The website serves it at /llms.txt, and the npm
 * package ships one for the pages inside it.
 *
 * An index, not every page in one file: that was close to 900KB, which an
 * agent truncates or refuses.
 */

export interface IndexedPage {
  /** The path below /docs, split at each slash; empty for the docs home. */
  slugs: string[];
  title: string;
  description?: string;
}

/** Sections in reading order; the first slug segment decides a page's section. */
const SECTIONS: Array<[string | null, string]> = [
  [null, "Getting started"],
  ["providers", "Storage providers"],
  ["integrations", "Framework integrations"],
  ["guides", "Guides"],
  ["recipes", "Recipes"],
  ["api", "API reference"],
  ["errors", "Error codes: what each means and how to fix it"],
];

/** Top-level pages that lead, in this order; the rest follow alphabetically. */
const LEADING = ["", "quick-start", "manual-setup", "how-it-works", "protocol"];

const isSection = (segment: string | undefined) =>
  segment !== undefined && SECTIONS.some(([name]) => name === segment);

export function llmsIndex<Page extends IndexedPage>(
  pages: readonly Page[],
  link: (page: Page) => string,
): string {
  return SECTIONS.map(([segment, title]) => {
    const lines = pages
      .filter(({ slugs }) =>
        segment === null ? !isSection(slugs[0]) : slugs[0] === segment,
      )
      .sort(
        (a, b) =>
          rank(a.slugs) - rank(b.slugs) ||
          a.slugs.join("/").localeCompare(b.slugs.join("/")),
      )
      .map(
        (page) =>
          `- [${page.title}](${link(page)})${page.description ? `: ${page.description}` : ""}`,
      );
    return lines.length ? `## ${title}\n\n${lines.join("\n")}` : "";
  })
    .filter(Boolean)
    .join("\n\n");
}

function rank(slugs: string[]): number {
  // Within a section, the folder's own index page ("/docs/providers") leads.
  if (isSection(slugs[0])) return slugs.length === 1 ? -1 : 0;
  const i = LEADING.indexOf(slugs[0] ?? "");
  return i === -1 ? LEADING.length : i;
}
