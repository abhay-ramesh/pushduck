"use client";

import { Check, Copy, Sparkles } from "lucide-react";
import { useCopyButton } from "fumadocs-ui/utils/use-copy-button";
import posthog from "posthog-js";
import { cn } from "../lib/cn";
import { SETUP_PROMPT } from "../lib/setup-prompt";
import { buttonVariants } from "./ui/button";

export function SetupPrompt() {
  const [checked, onClick] = useCopyButton(async () => {
    await navigator.clipboard.writeText(SETUP_PROMPT);
    posthog.capture("setup_prompt_copied", {
      location: window.location.pathname,
    });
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
