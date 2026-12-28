import { baseUrl } from "@/lib/metadata";
import { source } from "@/lib/source";

export const revalidate = false;

/**
 * The llms.txt index (https://llmstxt.org): what pushduck is, and one line
 * per docs page pointing at its markdown.
 *
 * This used to serve every page concatenated, close to 900KB, which an agent
 * either truncates or refuses. An index lets it read the few pages it needs.
 * The concatenation lives on at /llms-full.txt.
 */

/** Sections in reading order; the first slug segment decides a page's section. */
const SECTIONS: Array<[string | null, string]> = [
  [null, "Getting started"],
  ["providers", "Storage providers"],
  ["integrations", "Framework integrations"],
  ["guides", "Guides"],
  ["recipes", "Recipes"],
  ["api", "API reference"],
];

/** Top-level pages that lead, in this order; the rest follow alphabetically. */
const LEADING = ["", "quick-start", "manual-setup", "how-it-works", "protocol"];

export async function GET() {
  const url = (path: string) => new URL(path, baseUrl).toString();
  const pages = source.getPages();

  const sections = SECTIONS.map(([segment, title]) => {
    const inSection = pages
      .filter((page) =>
        segment === null
          ? page.slugs.length <= 1 &&
            !SECTIONS.some(([s]) => s === page.slugs[0])
          : page.slugs[0] === segment,
      )
      .sort(
        (a, b) => rank(a.slugs) - rank(b.slugs) || a.url.localeCompare(b.url),
      );

    const lines = inSection.map((page) => {
      const markdown = page.slugs.length
        ? `${page.url}.mdx`
        : "/docs/index.mdx";
      const description = page.data.description
        ? `: ${page.data.description}`
        : "";
      return `- [${page.data.title}](${url(markdown)})${description}`;
    });

    return lines.length ? `## ${title}\n\n${lines.join("\n")}` : "";
  });

  const body = `# Pushduck

> Direct-to-storage file uploads for any web app. The server signs; the browser uploads straight to S3, Cloudflare R2, Google Cloud Storage, MinIO, DigitalOcean Spaces or any S3-compatible store, so file bytes never pass through your server. TypeScript (React, Vue, Svelte, Solid, React Native), with Go and Python servers.

Install with \`npm install pushduck\`. The server defines upload routes with a schema builder; the client calls one hook per route. Every page below is markdown.

**Setting pushduck up in a project?** Follow the skill at ${url("/skill.md")}: it covers inspecting the project, the route, provider config, client, bucket CORS and verification, in order.

${sections.filter(Boolean).join("\n\n")}

## Optional

- [Setup skill](${url("/skill.md")}): step-by-step setup for coding agents; also \`npx skills add abhay-ramesh/pushduck\`.
- [Full documentation](${url("/llms-full.txt")}): every page above in a single file.
`;

  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

function rank(slugs: string[]): number {
  // Within a section, the folder's own index page ("/docs/providers") leads.
  if (SECTIONS.some(([s]) => s !== null && s === slugs[0]))
    return slugs.length === 1 ? -1 : 0;
  const i = LEADING.indexOf(slugs[0] ?? "");
  return i === -1 ? LEADING.length : i;
}
