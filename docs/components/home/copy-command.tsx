"use client";

import { useCopyButton } from "fumadocs-ui/utils/use-copy-button";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/cn";
import posthog from "posthog-js";

export function CopyCommand({
  command,
  label,
  className,
}: {
  command: string;
  /** Shown instead of a command too long to show, such as a prompt. */
  label?: string;
  className?: string;
}) {
  const [copied, copy] = useCopyButton(() => {
    posthog.capture("install_command_copied", { command });
    return navigator.clipboard.writeText(command);
  });
  const Icon = copied ? Check : Copy;

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? "Copied" : (label ?? `Copy "${command}"`)}
      className={cn(
        "inline-flex min-h-12 items-center justify-between gap-3 rounded-xl border-2 border-current px-4 py-2 text-left text-sm transition-colors hover:bg-current/10",
        label ? "font-semibold" : "font-mono",
        className,
      )}
    >
      {label ?? command}
      <Icon className="size-4 shrink-0" />
    </button>
  );
}
