import { execa } from "execa";
import fs from "fs-extra";
import path from "path";
import type { ProjectInfo } from "./project-detector";
import type { ProviderCredentials, ProviderType } from "./provider-setup";
import { generateEnvVariables } from "./provider-setup";

// Utility function to resolve import paths based on tsconfig path mappings
function resolveImportPath(
  projectInfo: ProjectInfo,
  targetPath: string, // e.g., "lib/upload-config"
  fromDir: string, // the importing file's folder, e.g. "src/app/api/upload"
): string {
  const { pathMappings, useSrcDir } = projectInfo;

  // First, try to find a matching path mapping
  for (const mapping of pathMappings) {
    const { alias, target } = mapping;

    // Check if we can use this alias for the target path
    if (alias.endsWith("/*")) {
      const aliasBase = alias.slice(0, -2); // Remove "/*"

      // For common patterns like "@/*" -> "./src/*" or "@/*" -> "./*"
      if (aliasBase === "@") {
        if (target === "./*" || target === "./src/*" || target === "src/*") {
          // Use alias if target structure matches our actual structure
          const shouldUseAlias =
            (target.includes("src") && useSrcDir) ||
            (!target.includes("src") && !useSrcDir) ||
            target === "./*"; // ./* works for both

          if (shouldUseAlias) {
            // `./*` starts at the project root, so it does not include src/.
            const root = useSrcDir && target === "./*" ? "src/" : "";
            return `"@/${root}${targetPath}"`;
          }
        }
      }
    }
  }

  // Fall back to relative imports
  // Calculate the correct target path based on the actual file structure
  let targetFullPath: string;
  if (targetPath.startsWith("lib/")) {
    // For lib imports (like lib/upload-config)
    const libDir = useSrcDir ? "src/lib" : "lib";
    targetFullPath = path.join(libDir, targetPath.replace(/^lib\//, ""));
  } else if (targetPath.startsWith("components/")) {
    // For component imports (like components/ui/upload-zone)
    const componentsDir = useSrcDir ? "src/components" : "components";
    targetFullPath = path.join(
      componentsDir,
      targetPath.replace(/^components\//, ""),
    );
  } else if (targetPath.startsWith("app/")) {
    // For app imports (like app/api/upload/route)
    const appDir = useSrcDir ? "src/app" : "app";
    targetFullPath = path.join(appDir, targetPath.replace(/^app\//, ""));
  } else {
    // Default case
    targetFullPath = targetPath;
  }

  const relativePath = path.relative(fromDir, targetFullPath);

  // Ensure forward slashes for imports and add ./ if needed
  const normalizedPath = relativePath.replace(/\\/g, "/");
  return `"${
    normalizedPath.startsWith(".") ? normalizedPath : `./${normalizedPath}`
  }"`;
}

/** What `init` can add besides the route, config and client. */
export type Examples = "full" | "components" | "none";

interface GenerateFilesOptions {
  projectInfo: ProjectInfo;
  provider: ProviderType;
  credentials: ProviderCredentials;
  apiPath: string;
  examples: Examples;
  /** Leaves out the note for coding agents. */
  skipAgents?: boolean;
}

/** A file's content and where it goes, relative to the project root. */
interface GeneratedFile {
  path: string;
  content: string;
}

export interface PlannedFile extends GeneratedFile {
  /**
   * What writing it does. `update` only ever adds lines to a file that is not
   * ours; `overwrite` replaces one that has been edited since.
   */
  action: "create" | "overwrite" | "update" | "unchanged";
}

/**
 * Every file `init` would write, and what that does to the project, without
 * writing anything. `--dry-run` shows this and {@link writePlan} carries it
 * out, so the two cannot disagree.
 */
export async function planFiles(
  options: GenerateFilesOptions,
): Promise<PlannedFile[]> {
  const { projectInfo, provider, credentials, apiPath, examples } = options;

  const generated = [
    createApiRoute(projectInfo, apiPath),
    createUploadConfig(projectInfo, provider, credentials),
    createUploadClient(projectInfo, apiPath),
    ...(examples === "none" ? [] : createComponents(projectInfo)),
    ...(examples === "full" ? [createExamplePage(projectInfo)] : []),
  ];

  const planned = await Promise.all(
    generated.map(async (file): Promise<PlannedFile> => {
      const existing = await read(projectInfo.rootDir, file.path);
      return {
        ...file,
        action:
          existing === undefined
            ? "create"
            : existing === file.content
              ? "unchanged"
              : "overwrite",
      };
    }),
  );

  const additions = await Promise.all([
    planEnvFile(projectInfo, provider, credentials),
    planGitignore(projectInfo),
    options.skipAgents ? undefined : planAgentsFile(projectInfo, apiPath),
  ]);
  return [...planned, ...additions.filter((file) => file !== undefined)];
}

export async function writePlan(
  rootDir: string,
  plan: readonly PlannedFile[],
): Promise<void> {
  for (const file of plan) {
    if (file.action === "unchanged") continue;
    await fs.outputFile(path.join(rootDir, file.path), file.content);
  }
}

async function read(
  rootDir: string,
  file: string,
): Promise<string | undefined> {
  const full = path.join(rootDir, file);
  return (await fs.pathExists(full)) ? fs.readFile(full, "utf8") : undefined;
}

/** `existing` with `lines` added at the end, on lines of their own. */
function append(existing: string | undefined, lines: string[]): string {
  const before = existing ?? "";
  const gap = before === "" ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  return `${before}${gap}${lines.join("\n")}\n`;
}

function createApiRoute(
  projectInfo: ProjectInfo,
  apiPath: string,
): GeneratedFile {
  const { router, typescript, useSrcDir } = projectInfo;
  const ext = typescript ? "ts" : "js";

  let filePath: string;
  let content: string;

  if (router === "app") {
    const appDir = useSrcDir ? "src/app" : "app";
    filePath = `${appDir}${apiPath}/route.${ext}`;
    const uploadConfigImport = resolveImportPath(
      projectInfo,
      "lib/upload-config",
      `${appDir}${apiPath}`,
    );
    content = `import { UploadError } from "pushduck/server";
import { upload } from ${uploadConfigImport};

${uploadRouter(typescript)}
export const { GET, POST } = uploadRouter.handlers;
`;
  } else {
    const pagesDir = useSrcDir ? "src/pages" : "pages";
    filePath = `${pagesDir}${apiPath}.${ext}`;
    const uploadConfigImport = resolveImportPath(
      projectInfo,
      "lib/upload-config",
      path.dirname(`${pagesDir}${apiPath}`),
    );
    content = `import { toNextJsPagesHandler } from "pushduck/adapters/nextjs-pages";
import { UploadError } from "pushduck/server";
import { upload } from ${uploadConfigImport};

${uploadRouter(typescript)}
export default toNextJsPagesHandler(uploadRouter.handlers);
`;
  }

  return { path: filePath, content };
}

/** The routes both routers mount. */
function uploadRouter(typescript: boolean): string {
  return `// Who is uploading. Replace this with your own sign-in check: return the user,
// or throw. Until you do, it accepts everyone in development and no one in
// production. If you need the request, .middleware() passes it as \`req\`.
async function requireUser() {
  if (process.env.NODE_ENV === "production") {
    throw new UploadError("UNAUTHORIZED", "Sign in to upload");
  }
  return { id: "demo-user" };
}

const uploadRouter = upload.createRouter({
  imageUpload: upload
    .image()
    .maxSize("5MB")
    .accept(["image/jpeg", "image/png", "image/webp"])
    .middleware(async () => ({ userId: (await requireUser()).id }))
    .paths({ prefix: ({ metadata }) => \`users/\${metadata.userId}\`, name: "unique" })
    .onComplete(async ({ file, storagePath }) => {
      // Save storagePath: it identifies the file and never expires.
      console.log("Stored", file.name, "at", storagePath);
    }),

  fileUpload: upload
    .file()
    .maxSize("10MB")
    .accept(["application/pdf", "application/msword", "text/plain"])
    .middleware(async () => ({ userId: (await requireUser()).id }))
    .paths({ prefix: ({ metadata }) => \`users/\${metadata.userId}\`, name: "unique" }),
});
${
  typescript
    ? `
// The client imports this type, so routes and their options are typed there.
export type AppUploadRouter = typeof uploadRouter;
`
    : ""
}`;
}

function createUploadConfig(
  projectInfo: ProjectInfo,
  provider: ProviderType,
  credentials: ProviderCredentials,
): GeneratedFile {
  const { typescript, useSrcDir } = projectInfo;
  const ext = typescript ? "ts" : "js";
  const libDir = useSrcDir ? "src/lib" : "lib";
  const filePath = `${libDir}/upload-config.${ext}`;

  const providerKey = getProviderConfigKey(provider);
  const envVars = getProviderEnvVars(provider, credentials);

  const content = `import { createUploadConfig } from "pushduck/server";

// One config for upload routes and server-side storage calls. The provider
// options are a function, so they are read on the first upload rather than at
// import — \`next build\` and other build steps run without credentials.
export const { upload, storage } = createUploadConfig()
  .provider("${providerKey}", () => ({
    ${envVars}
  }))
  .defaults({
    maxFileSize: "10MB",
  })
  .build();
`;

  return { path: filePath, content };
}

// NEW: Generate enhanced type-safe client
function createUploadClient(
  projectInfo: ProjectInfo,
  apiPath: string,
): GeneratedFile {
  const { typescript, router, useSrcDir } = projectInfo;
  const ext = typescript ? "ts" : "js";
  const libDir = useSrcDir ? "src/lib" : "lib";
  const filePath = `${libDir}/upload-client.${ext}`;

  let routePath: string;
  if (router === "app") {
    routePath = resolveImportPath(
      projectInfo,
      `app${apiPath}/route`,
      `${libDir}`,
    );
  } else {
    // For pages router, use relative import
    const pagesDir = useSrcDir ? "src/pages" : "pages";
    const relativePath = path.relative(libDir, `${pagesDir}${apiPath}`);
    const normalizedPath = relativePath.replace(/\\/g, "/");
    routePath = `"${
      normalizedPath.startsWith(".") ? normalizedPath : `./${normalizedPath}`
    }"`;
  }

  const content = typescript
    ? `import { createUploadClient } from "pushduck/client";
import type { AppUploadRouter } from ${routePath};

// One hook per route:
//   const { uploadFiles, files, isUploading } = upload.imageUpload();
export const upload = createUploadClient<AppUploadRouter>({
  endpoint: "${apiPath}",
});
`
    : `import { createUploadClient } from "pushduck/client";

// One hook per route:
//   const { uploadFiles, files, isUploading } = upload.imageUpload();
export const upload = createUploadClient({
  endpoint: "${apiPath}",
});
`;

  return { path: filePath, content };
}

function createComponents(projectInfo: ProjectInfo): GeneratedFile[] {
  const { typescript, useSrcDir } = projectInfo;
  const ext = typescript ? "tsx" : "jsx";
  const componentsDir = useSrcDir ? "src/components/ui" : "components/ui";

  // Enhanced Upload Zone with better UX
  const uploadZonePath = `${componentsDir}/upload-zone.${ext}`;
  const uploadZoneContent = `"use client";

import { useCallback } from "react";
import { useDropzone } from "react-dropzone";

${
  typescript
    ? `interface UploadZoneProps {
  onDrop: (files: File[]) => void;
  disabled?: boolean;
  className?: string;
  accept?: Record<string, string[]>;
  maxFiles?: number;
}

`
    : ""
}export function UploadZone({ 
  onDrop, 
  disabled, 
  className, 
  accept,
  maxFiles = 10 
}${typescript ? ": UploadZoneProps" : ""}) {
  const handleDrop = useCallback((files${typescript ? ": File[]" : ""}) => onDrop(files), [onDrop]);
  
  const { getRootProps, getInputProps, isDragActive, isDragReject } = useDropzone({
    onDrop: handleDrop,
    disabled,
    accept,
    maxFiles,
  });

  return (
    <div
      {...getRootProps()}
      className={\`
        border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-colors
        \${isDragActive && !isDragReject ? "border-blue-500 bg-blue-50" : ""}
        \${isDragReject ? "border-red-500 bg-red-50" : ""}
        \${!isDragActive && !isDragReject ? "border-gray-300 hover:border-gray-400" : ""}
        \${disabled ? "opacity-50 cursor-not-allowed" : ""}
        \${className || ""}
      \`}
    >
      <input {...getInputProps()} />
      <div className="space-y-2">
        <div className="text-2xl">📁</div>
        <p className="text-lg font-medium">
          {isDragActive
            ? isDragReject
              ? "Some files are not accepted"
              : "Drop files here"
            : "Drag & drop files or click to browse"}
        </p>
        <p className="text-sm text-gray-500">
          Maximum {maxFiles} files allowed
        </p>
      </div>
    </div>
  );
}
`;

  // Enhanced File List with progress and status
  const fileListPath = `${componentsDir}/file-list.${ext}`;
  const fileListContent = `"use client";

import { formatETA, formatUploadSpeed } from "pushduck";

${
  typescript
    ? `import type { S3UploadedFile } from "pushduck/client";

interface FileListProps {
  files: S3UploadedFile[];
}

`
    : ""
}export function FileList({ files }${typescript ? ": FileListProps" : ""}) {
  if (!files.length) return null;

  return (
    <div className="space-y-3">
      <h3 className="text-lg font-medium">Upload Progress</h3>
      {files.map((file) => (
        <div key={file.id} className="p-4 bg-white rounded-lg border shadow-sm">
          <div className="flex justify-between items-center mb-2">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-gray-900 truncate">
                {file.name}
              </p>
              <p className="text-xs text-gray-500">
                {(file.size / 1024 / 1024).toFixed(2)} MB
              </p>
            </div>
            
            <div className="flex gap-2 items-center">
              <span className={\`text-xs px-2 py-1 rounded-full \${
                file.status === "success"
                  ? "bg-green-100 text-green-800"
                  : file.status === "error"
                  ? "bg-red-100 text-red-800"
                  : "bg-blue-100 text-blue-800"
              }\`}>
                {file.status === "success" && "✅ Complete"}
                {file.status === "error" && "❌ Error"}
                {file.status === "uploading" && \`📤 \${file.progress}%\`}
                {file.status === "pending" && "⏳ Pending"}
              </span>
            </div>
          </div>

          {/* Progress Bar */}
          {(file.status === "uploading" || file.status === "pending") && (
            <div className="mb-2 w-full h-2 bg-gray-200 rounded-full">
              <div
                className="h-2 bg-blue-600 rounded-full transition-all duration-300"
                style={{ width: \`\${file.progress}%\` }}
              />
            </div>
          )}

          {/* Upload Stats */}
          {file.status === "uploading" && file.uploadSpeed && file.eta && (
            <div className="flex justify-between text-xs text-gray-500">
              <span>{formatUploadSpeed(file.uploadSpeed)}</span>
              <span>ETA: {formatETA(file.eta)}</span>
            </div>
          )}

          {/* Success State */}
          {file.status === "success" && file.presignedUrl && (
            <a
              href={file.presignedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-blue-600 underline hover:text-blue-800"
            >
              View uploaded file →
            </a>
          )}

          {/* Error State */}
          {file.status === "error" && file.error && (
            <p className="mt-1 text-sm text-red-600">{file.error}</p>
          )}
        </div>
      ))}
    </div>
  );
}
`;

  return [
    { path: uploadZonePath, content: uploadZoneContent },
    { path: fileListPath, content: fileListContent },
  ];
}

function createExamplePage(projectInfo: ProjectInfo): GeneratedFile {
  const { router, typescript, useSrcDir } = projectInfo;
  const ext = typescript ? "tsx" : "jsx";

  let filePath: string;
  if (router === "app") {
    const appDir = useSrcDir ? "src/app" : "app";
    filePath = `${appDir}/upload/page.${ext}`;
  } else {
    const pagesDir = useSrcDir ? "src/pages" : "pages";
    filePath = `${pagesDir}/upload.${ext}`;
  }

  // Resolve import paths based on tsconfig
  const currentDir =
    router === "app"
      ? useSrcDir
        ? `src/app/upload`
        : `app/upload`
      : useSrcDir
        ? `src/pages`
        : `pages`;

  const uploadClientImport = resolveImportPath(
    projectInfo,
    "lib/upload-client",
    currentDir,
  );

  const uploadZoneImport = resolveImportPath(
    projectInfo,
    "components/ui/upload-zone",
    currentDir,
  );

  const fileListImport = resolveImportPath(
    projectInfo,
    "components/ui/file-list",
    currentDir,
  );

  const content = `"use client";

import { useState } from "react";
import { upload } from ${uploadClientImport};
import { UploadZone } from ${uploadZoneImport};
import { FileList } from ${fileListImport};

export default function UploadPage() {
  const [activeTab, setActiveTab] = useState${typescript ? `<"images" | "files">` : ""}("images");
  
  // Enhanced type-safe hooks with property-based access
  const imageUpload = upload.imageUpload();
  const fileUpload = upload.fileUpload();
  
  const currentUpload = activeTab === "images" ? imageUpload : fileUpload;

  const handleUpload = async (files${typescript ? ": File[]" : ""}) => {
    try {
      await currentUpload.uploadFiles(files);
    } catch (error) {
      console.error("Upload failed:", error);
    }
  };

  return (
    <div className="container px-4 py-8 mx-auto max-w-4xl">
      <div className="mb-8">
        <h1 className="mb-2 text-3xl font-bold text-gray-900">
          File Upload Demo
        </h1>
        <p className="text-gray-600">
          Enhanced type-safe uploads with property-based client
        </p>
      </div>

      {/* Tab Navigation */}
      <div className="flex mb-6 border-b border-gray-200">
        <button
          onClick={() => setActiveTab("images")}
          className={\`px-4 py-2 font-medium text-sm border-b-2 \${
            activeTab === "images"
              ? "border-blue-500 text-blue-600"
              : "border-transparent text-gray-500 hover:text-gray-700"
          }\`}
        >
          🖼️ Images (.jpg, .png, .webp)
        </button>
        <button
          onClick={() => setActiveTab("files")}
          className={\`px-4 py-2 font-medium text-sm border-b-2 \${
            activeTab === "files"
              ? "border-blue-500 text-blue-600"
              : "border-transparent text-gray-500 hover:text-gray-700"
          }\`}
        >
          📄 Documents (.pdf, .doc, .txt)
        </button>
      </div>

      {/* Upload Area */}
      <div className="space-y-6">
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
          <div className="flex justify-between items-center p-4 bg-gray-50 rounded-lg">
            <div className="text-sm text-gray-600">
              {currentUpload.files.filter(f => f.status === "success").length} of{" "}
              {currentUpload.files.length} files uploaded
            </div>
            
            <div className="flex gap-2">
              {currentUpload.isUploading && (
                <div className="text-sm text-blue-600">
                  Uploading {currentUpload.files.filter(f => f.status === "uploading").length} files...
                </div>
              )}
              
              <button
                onClick={currentUpload.reset}
                disabled={currentUpload.isUploading}
                className="px-3 py-1 text-sm text-gray-600 hover:text-gray-800 disabled:opacity-50"
              >
                Clear All
              </button>
            </div>
          </div>
        )}

        {/* File List */}
        <FileList 
          files={currentUpload.files}
        />
        
        {/* Image Gallery */}
        {activeTab === "images" &&
          currentUpload.files.filter((f) => f.status === "success" && f.presignedUrl)
            .length > 0 && (
            <div className="space-y-4">
              <h3 className="text-lg font-semibold text-gray-800">
                📸 Uploaded Images
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {currentUpload.files
                  .filter((f) => f.status === "success" && f.presignedUrl)
                  .map((file) => (
                    <div
                      key={file.id}
                      className="group relative aspect-square border border-gray-200 rounded-lg overflow-hidden bg-gray-50 hover:border-gray-300 transition-colors"
                    >
                      <img
                        src={file.presignedUrl}
                        alt={file.name}
                        className="w-full h-full object-cover transition-transform group-hover:scale-105"
                        loading="lazy"
                      />
                      <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-20 transition-opacity" />
                      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/60 to-transparent p-2">
                        <p className="text-white text-xs truncate font-medium">
                          {file.name}
                        </p>
                        <p className="text-white/80 text-xs">
                          {(file.size / 1024 / 1024).toFixed(1)} MB
                        </p>
                      </div>
                      <a
                        href={file.presignedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity bg-white/90 hover:bg-white rounded-full p-1.5"
                        title="Open full size"
                      >
                        <svg
                          className="w-4 h-4 text-gray-700"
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
                  ))}
              </div>
            </div>
          )}

        {/* Error Display */}
        {currentUpload.errors.length > 0 && (
          <div className="p-4 bg-red-50 rounded-lg border border-red-200">
            <h4 className="mb-2 text-sm font-medium text-red-800">Upload Errors:</h4>
            <ul className="space-y-1">
              {currentUpload.errors.map((error, index) => (
                <li key={index} className="text-sm text-red-600">
                  • {error}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
`;

  return { path: filePath, content };
}

/**
 * Adds the provider's variables to `.env.local`: with their values where they
 * are known, empty where they are not. Variables already in an env file are
 * left alone.
 */
async function planEnvFile(
  { rootDir }: ProjectInfo,
  provider: ProviderType,
  credentials: ProviderCredentials,
): Promise<PlannedFile> {
  const file = ".env.local";
  const existing = await read(rootDir, file);
  const known = `${existing ?? ""}\n${(await read(rootDir, ".env")) ?? ""}`;

  const missing = Object.entries(
    generateEnvVariables(credentials, provider),
  ).filter(
    ([key]) => !new RegExp(`^\\s*(export\\s+)?${key}\\s*=`, "m").test(known),
  );

  if (missing.length === 0) {
    return { path: file, content: existing ?? "", action: "unchanged" };
  }
  return {
    path: file,
    content: append(existing, [
      "# Upload storage (pushduck)",
      ...missing.map(([key, value]) => `${key}=${value}`),
    ]),
    action: existing === undefined ? "create" : "update",
  };
}

/** Keeps `.env.local` out of git, when the repository would accept it. */
async function planGitignore({
  rootDir,
}: ProjectInfo): Promise<PlannedFile | undefined> {
  const { exitCode } = await execa(
    "git",
    ["check-ignore", "--quiet", ".env.local"],
    { cwd: rootDir, reject: false },
  );
  // 0: ignored. 1: not ignored. Anything else: no repository, or no git.
  if (exitCode !== 1) return undefined;

  const existing = await read(rootDir, ".gitignore");
  return {
    path: ".gitignore",
    content: append(existing, [".env.local"]),
    action: existing === undefined ? "create" : "update",
  };
}

const AGENTS_BLOCK = /<!-- BEGIN:pushduck -->.*?<!-- END:pushduck -->/s;

/**
 * Tells coding agents where the docs for the installed version are.
 *
 * Agents read AGENTS.md (or CLAUDE.md) in every session, and otherwise write
 * the API they remember from training. Only the marked block is ours: the rest
 * of the file is left alone, and running again updates the block in place.
 */
async function planAgentsFile(
  { rootDir, router, typescript, useSrcDir }: ProjectInfo,
  apiPath: string,
): Promise<PlannedFile> {
  const src = useSrcDir ? "src/" : "";
  const ext = typescript ? "ts" : "js";
  const route = `${src}${router === "app" ? `app${apiPath}/route` : `pages${apiPath}`}.${ext}`;
  const block = `<!-- BEGIN:pushduck -->
## File uploads

Uploads use pushduck. Before changing upload code, read the page you need from
\`node_modules/pushduck/dist/docs/llms.txt\` (or https://pushduck.org/llms.txt).
It matches the installed version, which may differ from what you remember.

- Routes, limits and who may upload: \`${route}\`
- Storage: \`${src}lib/upload-config.${ext}\`. Client: \`${src}lib/upload-client.${ext}\`
- Add a route: \`npx @pushduck/cli@latest add-route <name> --type image\`
- Check storage: \`npx @pushduck/cli@latest test\`, then \`cors check --origin <url>\`
<!-- END:pushduck -->`;

  const agents = await read(rootDir, "AGENTS.md");
  const claude = await read(rootDir, "CLAUDE.md");
  const [file, existing] =
    agents === undefined && claude !== undefined
      ? ["CLAUDE.md", claude]
      : ["AGENTS.md", agents];

  const content =
    existing !== undefined && AGENTS_BLOCK.test(existing)
      ? existing.replace(AGENTS_BLOCK, () => block)
      : append(existing, [block]);
  return {
    path: file,
    content,
    action:
      existing === undefined
        ? "create"
        : existing === content
          ? "unchanged"
          : "update",
  };
}

function getProviderConfigKey(provider: ProviderType): string {
  switch (provider) {
    case "aws":
      return "aws";
    case "cloudflare-r2":
      return "cloudflareR2";
    case "digitalocean":
      return "digitalOceanSpaces";
    case "minio":
      return "minio";
    case "neon":
      return "neonStorage";
    case "gcs":
      return "gcs";
    default:
      return provider;
  }
}

function getProviderEnvVars(
  provider: ProviderType,
  credentials: ProviderCredentials,
): string {
  switch (provider) {
    case "aws":
      return "region: process.env.AWS_REGION,\n      bucket: process.env.S3_BUCKET,\n      accessKeyId: process.env.AWS_ACCESS_KEY_ID,\n      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,";
    case "cloudflare-r2":
      return (
        "accountId: process.env.CLOUDFLARE_ACCOUNT_ID,\n      bucket: process.env.R2_BUCKET,\n      accessKeyId: process.env.CLOUDFLARE_R2_ACCESS_KEY_ID,\n      secretAccessKey: process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY," +
        // A literal rather than process.env: the option is typed as the
        // jurisdictions Cloudflare defines, and the jurisdiction is a fixed
        // property of the bucket, not a secret.
        (credentials.jurisdiction
          ? `\n      jurisdiction: ${JSON.stringify(credentials.jurisdiction)},`
          : "")
      );
    case "digitalocean":
      return "region: process.env.DO_SPACES_REGION,\n      bucket: process.env.DO_SPACES_BUCKET,\n      accessKeyId: process.env.DO_SPACES_ACCESS_KEY_ID,\n      secretAccessKey: process.env.DO_SPACES_SECRET_ACCESS_KEY,";
    case "minio":
      return "endpoint: process.env.MINIO_ENDPOINT,\n      bucket: process.env.MINIO_BUCKET,\n      accessKeyId: process.env.MINIO_ACCESS_KEY_ID,\n      secretAccessKey: process.env.MINIO_SECRET_ACCESS_KEY,\n      region: process.env.MINIO_REGION,";
    case "neon":
      return "endpoint: process.env.AWS_ENDPOINT_URL_S3,\n      bucket: process.env.NEON_STORAGE_BUCKET,\n      accessKeyId: process.env.AWS_ACCESS_KEY_ID,\n      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,\n      region: process.env.AWS_REGION,";
    case "gcs":
      return "bucket: process.env.GCS_BUCKET,\n      accessKeyId: process.env.GCS_ACCESS_KEY_ID, // HMAC access ID (GOOG…)\n      secretAccessKey: process.env.GCS_SECRET_ACCESS_KEY,";
    default:
      return "";
  }
}
