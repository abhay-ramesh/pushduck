import { baseUrl } from "@/lib/metadata";
import { plainMarkdown } from "@/lib/plain-markdown";
import type { source } from "@/lib/source";
import type { InferPageType } from "fumadocs-core/source";

const absolute = (path: string) => new URL(path, baseUrl).toString();

/** A docs page's address with its Markdown at the end: `/docs/quick-start.md`. */
export const markdownPath = (url: string) => `${url}.md`;

/**
 * Links as an agent can follow them: with the site's address, since the text
 * is often read away from the site, and to a page's Markdown, not its HTML.
 */
function link(url: string): string {
  const [, page, hash = ""] = /^(\/docs(?:\/[^#]*)?)(#.*)?$/.exec(url) ?? [];
  if (page) return absolute(markdownPath(page.replace(/\/$/, "")) + hash);
  return url.startsWith("/") ? absolute(url) : url;
}

/** A docs page as Markdown, for agents and the "copy page" button. */
export async function getLLMText(page: InferPageType<typeof source>) {
  const { markdown } = plainMarkdown(await page.data.getText("raw"), { link });
  // The address, so a page read on its own, or in llms-full.txt, can be cited.
  const [title, ...rest] = markdown.split("\n");
  return [title, "", `Page: ${absolute(page.url)}`, ...rest].join("\n");
}

/** What an agent that landed on one page can't tell from it. */
export const AGENT_NOTE = `> Every page, as Markdown: ${absolute("/llms.txt")}. If pushduck is installed, read \`node_modules/pushduck/dist/docs/llms.txt\` instead: it matches the installed version, and this site documents the latest.`;
