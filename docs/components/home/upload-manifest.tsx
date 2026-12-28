"use client";

import { cn } from "@/lib/cn";
import { upload } from "@/lib/upload-client";
import { Check, FileUp, X } from "lucide-react";
import posthog from "posthog-js";
import type { UploadedFile } from "pushduck";
import { useState, type DragEvent } from "react";

const ACCEPT = ["image/jpeg", "image/png", "image/webp"];

const STEPS = [
  {
    title: "Sign",
    text: "The server checks the file against the route and signs a URL.",
  },
  {
    title: "Upload",
    text: "The browser sends the bytes to the bucket with it.",
  },
  {
    title: "Complete",
    text: "The server confirms the object and runs onComplete.",
  },
];

/** How many of the steps this file has finished. */
function finishedSteps(file: UploadedFile | undefined): number {
  if (!file || file.status === "pending") return 0;
  if (file.status === "success") return 3;
  if (file.progress >= 100) return 2;
  // "uploading" means the URL is signed, even before the first progress event.
  return file.status === "uploading" || file.progress > 0 ? 1 : 0;
}

function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/** A real upload to a real bucket, shown as the three requests it is made of. */
export function UploadManifest() {
  const { uploadFiles, files, errors, isUploading } = upload.imageUpload();
  const [isOver, setIsOver] = useState(false);

  const file = files.at(-1);
  const finished = finishedSteps(file);
  const failure = file?.status === "error" ? file.error : errors.at(-1);
  const sent = file ? (file.size * file.progress) / 100 : 0;

  async function send(selected: FileList | null) {
    const [first] = Array.from(selected ?? []);
    if (!first) return;

    posthog.capture("homepage_upload_started", {
      file_type: first.type,
      total_size_bytes: first.size,
    });
    const stored = await uploadFiles([first]);
    posthog.capture(
      stored.length > 0
        ? "homepage_upload_completed"
        : "homepage_upload_failed",
    );
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setIsOver(false);
    if (!isUploading) void send(event.dataTransfer.files);
  }

  return (
    <div className="grid overflow-hidden rounded-2xl border-2 border-ink bg-fd-card md:grid-cols-2 dark:border-fd-foreground/30">
      <label
        onDrop={drop}
        onDragOver={(event) => {
          event.preventDefault();
          setIsOver(true);
        }}
        onDragLeave={() => setIsOver(false)}
        className={cn(
          "group m-4 flex min-h-64 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-fd-ring",
          isOver
            ? "border-fd-primary bg-duck/40"
            : "border-fd-foreground/30 bg-duck/15 hover:bg-duck/25 dark:bg-duck/5 dark:hover:bg-duck/10",
          isUploading && "pointer-events-none",
        )}
      >
        <input
          type="file"
          accept={ACCEPT.join(",")}
          disabled={isUploading}
          onChange={(event) => {
            void send(event.target.files);
            event.target.value = "";
          }}
          className="sr-only"
        />
        {file?.status === "success" && file.presignedUrl ? (
          <img
            src={file.presignedUrl}
            alt={file.name}
            className="size-20 rounded-lg object-cover"
          />
        ) : (
          <FileUp className="size-14 text-fd-primary" strokeWidth={1.5} />
        )}
        <span className="mt-5 inline-flex h-11 items-center rounded-xl bg-fd-primary px-5 font-semibold text-fd-primary-foreground group-hover:opacity-90">
          {isUploading ? "Sending" : file ? "Send another" : "Send an image"}
        </span>
        <span className="mt-4 max-w-[38ch] text-sm text-pretty text-fd-muted-foreground">
          Choose or drop a JPG, PNG or WebP up to 5 MB. It goes to our public
          demo bucket, so don't send anything private.
        </span>
      </label>

      <div className="flex flex-col border-t-2 border-fd-border md:border-t-0 md:border-l-2">
        <ol className="flex-1 px-6 py-2">
          {STEPS.map((step, index) => {
            const done = index < finished;
            const current = Boolean(file) && index === finished;
            const failed = current && Boolean(failure);

            return (
              <li
                key={step.title}
                aria-current={current ? "step" : undefined}
                className="flex gap-4 border-b border-fd-border py-4 last:border-b-0"
              >
                <span
                  className={cn(
                    "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2 text-xs font-semibold transition-colors",
                    done &&
                      "border-fd-primary bg-fd-primary text-fd-primary-foreground",
                    current && !failed && "border-bill text-bill",
                    failed && "border-fd-error text-fd-error",
                    !done &&
                      !current &&
                      "border-fd-border text-fd-muted-foreground",
                  )}
                >
                  {done ? (
                    <Check className="size-3.5" strokeWidth={3} />
                  ) : failed ? (
                    <X className="size-3.5" strokeWidth={3} />
                  ) : (
                    index + 1
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-4 font-semibold">
                    {step.title}
                    {index === 1 && file && finished > 0 && (
                      <span className="font-mono text-sm font-normal tabular-nums">
                        {Math.round(file.progress)}%
                      </span>
                    )}
                  </span>
                  <span
                    className={cn(
                      "block text-sm break-words",
                      failed ? "text-fd-error" : "text-fd-muted-foreground",
                    )}
                  >
                    {failed
                      ? failure
                      : index === 2 && done
                        ? `Stored as ${file?.storagePath}`
                        : step.text}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
        <dl
          aria-live="polite"
          className="grid grid-cols-2 border-t-2 border-fd-border"
        >
          <Counter label="File bytes to the bucket" value={megabytes(sent)} />
          <Counter label="File bytes through the server" value="0.00 MB" />
        </dl>
      </div>
    </div>
  );
}

function Counter({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col justify-between gap-1 px-6 py-4 not-first:border-l not-first:border-fd-border">
      <dt className="text-sm text-fd-muted-foreground">{label}</dt>
      <dd className="font-mono text-2xl font-medium tracking-tight tabular-nums sm:text-3xl">
        {value}
      </dd>
    </div>
  );
}
