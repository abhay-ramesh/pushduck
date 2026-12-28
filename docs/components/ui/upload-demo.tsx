"use client";

import { upload } from "@/lib/upload-client";
import posthog from "posthog-js";
import { formatETA, formatUploadSpeed } from "pushduck";
import { useState } from "react";
import { UploadZone } from "./upload-zone";

interface UploadDemoProps {
  title?: string;
  description?: string;
  showTabs?: boolean;
  defaultTab?: "images" | "files";
  compact?: boolean;
}

export function UploadDemo({
  title = "Interactive Upload Demo",
  description = "Try uploading multiple files to see overall progress tracking in action",
  showTabs = true,
  defaultTab = "images",
  compact = false,
}: UploadDemoProps) {
  const [activeTab, setActiveTab] = useState<"images" | "files">(defaultTab);

  // Enhanced type-safe hooks with property-based access
  const imageUpload = upload.imageUpload();
  const fileUpload = upload.fileUpload();

  const currentUpload = activeTab === "images" ? imageUpload : fileUpload;

  const handleUpload = async (files: File[]) => {
    posthog.capture("demo_upload_started", {
      file_count: files.length,
      file_types: files.map((f) => f.type),
      tab: activeTab,
      total_size_bytes: files.reduce((sum, f) => sum + f.size, 0),
    });
    try {
      await currentUpload.uploadFiles(files);
      posthog.capture("demo_upload_completed", {
        file_count: files.length,
        tab: activeTab,
      });
    } catch (error) {
      console.error("Upload failed:", error);
      posthog.captureException(error);
    }
  };

  return (
    <div className="my-6 not-prose">
      <div className="overflow-hidden rounded-lg border border-fd-border bg-fd-card">
        {/* Header */}
        <div className="px-6 py-4 border-b border-fd-border bg-fd-muted/30">
          <h3 className="mb-1 text-lg font-semibold text-fd-card-foreground">
            {title}
          </h3>
          <p className="text-sm text-fd-muted-foreground">{description}</p>
        </div>

        <div className="p-6">
          {/* Demo Notice */}
          {!compact && (
            <div className="p-3 mb-4 bg-blue-50 rounded-md border border-blue-200 dark:bg-blue-950/20 dark:border-blue-800">
              <div className="flex gap-2 items-start">
                <div className="text-blue-500 mt-0.5">ℹ️</div>
                <div>
                  <p className="text-sm text-blue-700 dark:text-blue-300">
                    <strong>Live Demo:</strong> Files are uploaded to Cloudflare
                    R2. Don't upload sensitive information.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Feature Badges */}
          {!compact && (
            <div className="flex flex-wrap gap-2 mb-4">
              <span className="inline-flex items-center px-2 py-1 text-xs font-medium text-green-800 bg-green-100 rounded-full dark:bg-green-900/20 dark:text-green-300">
                ✅ Type-Safe
              </span>
              <span className="inline-flex items-center px-2 py-1 text-xs font-medium text-blue-800 bg-blue-100 rounded-full dark:bg-blue-900/20 dark:text-blue-300">
                ⚡ Property-Based
              </span>
              <span className="inline-flex items-center px-2 py-1 text-xs font-medium text-orange-800 bg-orange-100 rounded-full dark:bg-orange-900/20 dark:text-orange-300">
                📊 Overall Progress
              </span>
              <span className="inline-flex items-center px-2 py-1 text-xs font-medium text-purple-800 bg-purple-100 rounded-full dark:bg-purple-900/20 dark:text-purple-300">
                ☁️ Cloudflare R2
              </span>
            </div>
          )}

          {/* Tab Navigation */}
          {showTabs && (
            <div className="flex mb-4 border-b border-fd-border">
              <button
                onClick={() => setActiveTab("images")}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                  activeTab === "images"
                    ? "border-fd-primary text-fd-primary"
                    : "border-transparent text-fd-muted-foreground hover:text-fd-foreground"
                }`}
              >
                🖼️ Images
              </button>
              <button
                onClick={() => setActiveTab("files")}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                  activeTab === "files"
                    ? "border-fd-primary text-fd-primary"
                    : "border-transparent text-fd-muted-foreground hover:text-fd-foreground"
                }`}
              >
                📄 Documents
              </button>
            </div>
          )}

          {/* Upload Area */}
          <div className="space-y-4">
            <UploadZone
              onDrop={handleUpload}
              disabled={currentUpload.isUploading}
              accept={
                activeTab === "images"
                  ? { "image/*": [".jpg", ".jpeg", ".png", ".webp"] }
                  : {
                      "application/pdf": [".pdf"],
                      "application/msword": [".doc"],
                      "text/plain": [".txt"],
                    }
              }
              maxFiles={activeTab === "images" ? 5 : 3}
            />

            {/* Status and Actions */}
            {currentUpload.files.length > 0 && (
              <div className="space-y-3">
                <div className="flex justify-between items-center p-3 rounded-md bg-fd-muted/50">
                  <div className="text-sm text-fd-muted-foreground">
                    <span className="font-medium text-fd-foreground">
                      {
                        currentUpload.files.filter(
                          (f) => f.status === "success",
                        ).length
                      }
                    </span>{" "}
                    of{" "}
                    <span className="font-medium text-fd-foreground">
                      {currentUpload.files.length}
                    </span>{" "}
                    files uploaded
                  </div>

                  <div className="flex gap-2 items-center">
                    {currentUpload.isUploading && (
                      <div className="flex gap-2 items-center text-sm text-fd-primary">
                        <div className="w-3 h-3 rounded-full border-2 animate-spin border-fd-primary border-t-transparent"></div>
                        Uploading...
                      </div>
                    )}

                    <button
                      onClick={currentUpload.reset}
                      disabled={currentUpload.isUploading}
                      className="px-2 py-1 text-xs rounded border transition-colors text-fd-muted-foreground hover:text-fd-foreground disabled:opacity-50 border-fd-border hover:border-fd-border-hover"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {/* Overall Progress Tracking */}
                {currentUpload.isUploading &&
                  currentUpload.progress !== undefined && (
                    <div className="p-4 rounded-md bg-gradient-to-r from-fd-background to-fd-muted/20 border border-fd-border">
                      <div className="flex justify-between items-center mb-3">
                        <div className="flex items-center gap-2">
                          <div className="w-2 h-2 bg-fd-primary rounded-full animate-pulse"></div>
                          <h4 className="text-sm font-medium text-fd-foreground">
                            Overall Progress
                          </h4>
                        </div>
                        <span className="text-lg font-semibold text-fd-primary">
                          {Math.round(currentUpload.progress)}%
                        </span>
                      </div>

                      {/* Overall Progress Bar */}
                      <div className="w-full h-3 bg-fd-muted rounded-full mb-3 overflow-hidden">
                        <div
                          className="h-3 bg-gradient-to-r from-fd-primary to-fd-primary/80 rounded-full transition-all duration-500 ease-out"
                          style={{ width: `${currentUpload.progress}%` }}
                        />
                      </div>

                      {/* Overall Stats */}
                      <div className="grid grid-cols-2 gap-4 text-sm">
                        <div className="flex items-center gap-1">
                          <span className="text-fd-muted-foreground">
                            Speed:
                          </span>
                          <span className="font-medium text-fd-foreground">
                            {currentUpload.uploadSpeed !== undefined &&
                            currentUpload.uploadSpeed > 0
                              ? formatUploadSpeed(currentUpload.uploadSpeed)
                              : "Calculating..."}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <span className="text-fd-muted-foreground">ETA:</span>
                          <span className="font-medium text-fd-foreground">
                            {currentUpload.eta !== undefined &&
                            currentUpload.eta > 0
                              ? formatETA(currentUpload.eta)
                              : "Calculating..."}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
              </div>
            )}

            {/* File List */}
            {currentUpload.files.length > 0 && (
              <div className="space-y-2">
                {currentUpload.files.map((file) => (
                  <div
                    key={file.id}
                    className="p-3 rounded-md border bg-fd-background border-fd-border"
                  >
                    <div className="flex justify-between items-center mb-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate text-fd-foreground">
                          {file.name}
                        </p>
                        <p className="text-xs text-fd-muted-foreground">
                          {(file.size / 1024 / 1024).toFixed(2)} MB
                        </p>
                      </div>

                      <span
                        className={`text-xs px-2 py-1 rounded-full ${
                          file.status === "success"
                            ? "bg-green-100 text-green-800 dark:bg-green-900/20 dark:text-green-300"
                            : file.status === "error"
                              ? "bg-red-100 text-red-800 dark:bg-red-900/20 dark:text-red-300"
                              : "bg-blue-100 text-blue-800 dark:bg-blue-900/20 dark:text-blue-300"
                        }`}
                      >
                        {file.status === "success" && "✅ Complete"}
                        {file.status === "error" && "❌ Error"}
                        {file.status === "uploading" && `📤 ${file.progress}%`}
                        {file.status === "pending" && "⏳ Pending"}
                      </span>
                    </div>

                    {/* Progress Bar */}
                    {(file.status === "uploading" ||
                      file.status === "pending") && (
                      <div className="w-full h-1.5 bg-fd-muted rounded-full">
                        <div
                          className="h-1.5 bg-fd-primary rounded-full transition-all duration-300"
                          style={{ width: `${file.progress}%` }}
                        />
                      </div>
                    )}

                    {/* Upload Stats - ETA and Speed */}
                    {file.status === "uploading" &&
                      (file.uploadSpeed || file.eta) && (
                        <div className="flex justify-between text-xs text-fd-muted-foreground mt-1">
                          {file.uploadSpeed && (
                            <span>{formatUploadSpeed(file.uploadSpeed)}</span>
                          )}
                          {file.eta && <span>ETA: {formatETA(file.eta)}</span>}
                        </div>
                      )}

                    {/* Success State */}
                    {file.status === "success" && file.presignedUrl && (
                      <div className="mt-2 space-y-2">
                        {/* Image Preview */}
                        {activeTab === "images" &&
                          file.type?.startsWith("image/") && (
                            <div className="overflow-hidden rounded-md border border-fd-border">
                              <img
                                src={file.presignedUrl || file.presignedUrl}
                                alt={file.name}
                                className="w-full h-32 object-cover"
                                onError={(e) => {
                                  // Fallback if image fails to load
                                  e.currentTarget.style.display = "none";
                                }}
                              />
                            </div>
                          )}

                        {/* File Link */}
                        <a
                          href={file.presignedUrl || file.presignedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-fd-primary hover:underline"
                        >
                          {activeTab === "images"
                            ? "🖼️ View full size"
                            : "📄 Open file"}{" "}
                          →
                        </a>
                      </div>
                    )}

                    {/* Error State */}
                    {file.status === "error" && file.error && (
                      <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                        {file.error}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Error Display */}
            {currentUpload.errors.length > 0 && (
              <div className="p-3 bg-red-50 rounded-md border border-red-200 dark:bg-red-950/20 dark:border-red-800">
                <h4 className="mb-1 text-sm font-medium text-red-800 dark:text-red-300">
                  Upload Errors:
                </h4>
                <ul className="space-y-1">
                  {currentUpload.errors.map((error, index) => (
                    <li
                      key={index}
                      className="text-sm text-red-600 dark:text-red-400"
                    >
                      • {error}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Image Gallery */}
            {activeTab === "images" &&
              currentUpload.files.filter(
                (f) =>
                  f.status === "success" &&
                  f.presignedUrl &&
                  f.type?.startsWith("image/"),
              ).length > 0 && (
                <div className="mt-4 p-4 rounded-md border bg-fd-muted/20 border-fd-border">
                  <h4 className="mb-3 text-sm font-medium text-fd-foreground">
                    🖼️ Uploaded Images Gallery
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {currentUpload.files
                      .filter(
                        (f) =>
                          f.status === "success" &&
                          f.presignedUrl &&
                          f.type?.startsWith("image/"),
                      )
                      .map((file) => (
                        <div key={file.id} className="group relative">
                          <div className="aspect-square overflow-hidden rounded-md border border-fd-border bg-fd-background">
                            <img
                              src={file.presignedUrl || file.presignedUrl}
                              alt={file.name}
                              className="w-full h-full object-cover transition-transform group-hover:scale-105"
                            />
                          </div>
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors rounded-md" />
                          <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
                            <a
                              href={file.presignedUrl || file.presignedUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center justify-center w-8 h-8 bg-white/90 rounded-full text-fd-primary hover:bg-white transition-colors"
                              title="View full size"
                            >
                              <svg
                                className="w-4 h-4"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                                />
                              </svg>
                            </a>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}

            {/* Empty State */}
            {currentUpload.files.length === 0 && (
              <div className="py-6 text-center text-fd-muted-foreground">
                <div className="mb-2 text-2xl">📤</div>
                <p className="text-sm">Drop files above or click to browse</p>
              </div>
            )}
          </div>

          {/* Code Example */}
          {!compact && (
            <div className="p-4 mt-6 rounded-md border bg-fd-background border-fd-border">
              <h4 className="mb-2 text-sm font-semibold text-fd-foreground">
                💻 Code powering this demo:
              </h4>
              <pre className="overflow-x-auto text-xs text-fd-muted-foreground">
                <code>{`// Enhanced type-safe client
const ${activeTab === "images" ? "imageUpload" : "fileUpload"} = upload.${
                  activeTab === "images" ? "imageUpload" : "fileUpload"
                }();

// Upload with full type safety
await ${
                  activeTab === "images" ? "imageUpload" : "fileUpload"
                }.uploadFiles(files);

// Access state with TypeScript inference
const { 
  files,        // Individual file progress
  isUploading,  // Upload status
  errors,       // Any errors
  progress,     // Overall progress (0-100)
  uploadSpeed,  // Overall bytes/sec
  eta          // Overall time remaining
} = ${activeTab === "images" ? "imageUpload" : "fileUpload"};`}</code>
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
