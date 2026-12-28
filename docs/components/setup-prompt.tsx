"use client";

import { Check, Copy, Sparkles } from "lucide-react";
import { useCopyButton } from "fumadocs-ui/utils/use-copy-button";
import posthog from "posthog-js";
import { cn } from "../lib/cn";
import { buttonVariants } from "./ui/button";

/**
 * One prompt that sets pushduck up end to end in any coding agent.
 *
 * It points at the skill rather than restating it, so the prompt never goes
 * stale: the skill at /skill.md is the single source of truth for the steps.
 */
export const SETUP_PROMPT = `Add file uploads to this project with pushduck.

Read https://pushduck.org/skill.md and follow it: inspect the framework, package manager, storage provider and auth first, then install pushduck, create the upload route and client, configure the bucket's CORS, and verify an upload works. Ask me before using credentials you can't find or changing a production bucket.`;

export function SetupPrompt() {
  const [checked, onClick] = useCopyButton(() => {
    posthog.capture("setup_prompt_copied", {
      location: window.location.pathname,
    });
    return navigator.clipboard.writeText(SETUP_PROMPT);
  });

  return (
    <div className="not-prose my-6 rounded-xl border bg-fd-card p-4">
      <div className="mb-3 flex items-center justify-between gap-4">
        <p className="flex items-center gap-2 text-sm font-medium">
          <Sparkles className="size-4 text-fd-primary" />
          Set up with an AI agent
        </p>
        <button
          type="button"
          onClick={onClick}
          className={cn(
            buttonVariants({
              color: "secondary",
              size: "sm",
              className: "gap-2 [&_svg]:size-3.5",
            }),
          )}
        >
          {checked ? <Check /> : <Copy />}
          {checked ? "Copied" : "Copy prompt"}
        </button>
      </div>
      <pre className="whitespace-pre-wrap break-words rounded-lg bg-fd-muted p-3 text-xs leading-relaxed text-fd-muted-foreground">
        {SETUP_PROMPT}
      </pre>
      <p className="mt-3 text-xs text-fd-muted-foreground">
        Paste into Claude Code, Cursor, Codex, Copilot or any coding agent. To
        install it as a skill instead:{" "}
        <code>npx skills add abhay-ramesh/pushduck</code>
      </p>
    </div>
  );
}
