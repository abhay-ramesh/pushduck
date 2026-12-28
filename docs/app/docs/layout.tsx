import { baseOptions } from "@/app/layout.config";
import { baseUrl } from "@/lib/metadata";
import { source } from "@/lib/source";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import type { ReactNode } from "react";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <AgentNote />
      <DocsLayout
        {...baseOptions}
        tree={source.pageTree}
        sidebar={{
          defaultOpenLevel: 0,
          collapsible: false,
          footer: null,
        }}
        nav={{ ...baseOptions.nav }}
      >
        {children}
      </DocsLayout>
    </>
  );
}

/**
 * Agents given a page's HTML meet the whole sidebar before its first word.
 * This comes first and says where the same page is as Markdown. It is not for
 * people, so it is neither visible nor read aloud.
 */
function AgentNote() {
  return (
    <p className="sr-only" aria-hidden="true">
      {`For AI agents: every page of these docs is Markdown at its address with .md added, such as ${baseUrl.origin}/docs/quick-start.md. The index is ${baseUrl.origin}/llms.txt.`}
    </p>
  );
}
