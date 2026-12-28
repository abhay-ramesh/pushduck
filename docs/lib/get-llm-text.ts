import { baseUrl } from "@/lib/metadata";
import { plainMarkdown } from "@/lib/plain-markdown";
import type { source } from "@/lib/source";
import type { InferPageType } from "fumadocs-core/source";

/** A docs page as Markdown, for agents and the "copy page" button. */
export async function getLLMText(page: InferPageType<typeof source>) {
  const { markdown } = plainMarkdown(await page.data.getText("raw"));
  // The address, so a page read on its own, or in llms-full.txt, can be cited.
  const [title, ...rest] = markdown.split("\n");
  return [title, "", `Page: ${new URL(page.url, baseUrl)}`, ...rest].join("\n");
}
