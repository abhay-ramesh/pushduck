"use client";

import { useCopyButton } from "fumadocs-ui/utils/use-copy-button";
import { Check, Copy } from "lucide-react";
import posthog from "posthog-js";

export function CopyCommand({ command }: { command: string }) {
  const [copied, copy] = useCopyButton(() => {
    posthog.capture("install_command_copied", { command });
    return navigator.clipboard.writeText(command);
  });
  const Icon = copied ? Check : Copy;

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? "Copied" : `Copy "${command}"`}
      className="inline-flex h-12 items-center gap-3 rounded-xl border-2 border-current px-4 font-mono text-sm transition-colors hover:bg-on-field/10"
    >
      {command}
      <Icon className="size-4" />
    </button>
  );
}
