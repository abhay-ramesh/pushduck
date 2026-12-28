/**
 * @fileoverview The code `pushduck init` writes works, in every kind of
 * project it writes it for.
 *
 * It is the first pushduck code a new user has, and it was only ever looked at
 * as text. So a Pages Router project got App Router exports, a JavaScript
 * project got `export type`, and a project without an `@/` alias got imports
 * that resolved one folder too high. Here each variant is generated into a
 * project and compiled against the library's source.
 */

import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Glob } from "bun";
import { afterAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { generateRouteConfig } from "../commands/add-route";
import type { ProjectInfo } from "./project-detector";
import { planFiles, writePlan } from "./simple-file-generator";

setDefaultTimeout(30_000);

const PACKAGES = path.resolve(import.meta.dir, "../../..");
const dirs: string[] = [];
afterAll(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

/** Inside packages/ui, so react and the DOM types resolve. */
async function project(over: Partial<ProjectInfo>) {
  const rootDir = await mkdtemp(path.join(PACKAGES, "ui/.generated-"));
  dirs.push(rootDir);
  const plan = await planFiles({
    projectInfo: {
      framework: "nextjs",
      version: "16.0.0",
      router: "app",
      typescript: true,
      cssFramework: "tailwind",
      packageManager: "npm",
      installed: [],
      rootDir,
      useSrcDir: false,
      pathMappings: [],
      ...over,
    },
    provider: "aws",
    credentials: {
      accessKeyId: "k",
      secretAccessKey: "s",
      region: "us-east-1",
      bucket: "b",
    },
    apiPath: "/api/upload",
    examples: "full",
  });
  await writePlan(rootDir, plan);
  const files = [...new Glob("**/*.{ts,tsx,js,jsx}").scanSync(rootDir)];
  return { rootDir, files };
}

const LAYOUTS = (["app", "pages"] as const).flatMap((router) =>
  [false, true].flatMap((useSrcDir) =>
    [undefined, "./*", ...(useSrcDir ? ["./src/*"] : [])].map((alias) => ({
      router,
      useSrcDir,
      alias,
      name: `${router} router, ${useSrcDir ? "src/" : "root"}, ${alias ? `@/* → ${alias}` : "no alias"}`,
    })),
  ),
);

describe("generated TypeScript compiles", () => {
  it.concurrent.each(LAYOUTS)("$name", async ({ router, useSrcDir, alias }) => {
    const { rootDir } = await project({
      router,
      useSrcDir,
      pathMappings: alias ? [{ alias: "@/*", target: alias }] : [],
    });
    // react-dropzone is installed by init, not here.
    await writeFile(
      path.join(rootDir, "env.d.ts"),
      `declare module "react-dropzone" { export const useDropzone: (options: object) => any; }`,
    );
    await writeFile(
      path.join(rootDir, "tsconfig.json"),
      JSON.stringify({
        extends: "../../../tsconfig.base.json",
        compilerOptions: {
          jsx: "react-jsx",
          types: ["node"],
          paths: {
            ...(alias && { "@/*": [alias] }),
            pushduck: ["../../pushduck/src/index.ts"],
            "pushduck/client": ["../../pushduck/src/client.ts"],
            "pushduck/server": ["../../pushduck/src/server.ts"],
            "pushduck/adapters/*": ["../../pushduck/src/adapters/*.ts"],
          },
        },
        include: ["**/*.ts", "**/*.tsx"],
      }),
    );

    const check = Bun.spawn(
      ["bun", "check", "--no-script", "--no-pretty", "-p", rootDir],
      {
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [out, err, code] = await Promise.all([
      new Response(check.stdout).text(),
      new Response(check.stderr).text(),
      check.exited,
    ]);
    expect(code === 0 ? "" : out + err).toBe("");
  });
});

describe("generated JavaScript is JavaScript, and its imports exist", () => {
  const parser = new Bun.Transpiler({ loader: "jsx" });

  it.each(LAYOUTS.filter(({ alias }) => !alias))(
    "$name",
    async ({ router, useSrcDir }) => {
      const { rootDir, files } = await project({
        router,
        useSrcDir,
        typescript: false,
      });
      expect(files.filter((file) => /\.tsx?$/.test(file))).toEqual([]);

      for (const file of files) {
        const { imports } = parser.scan(
          await readFile(path.join(rootDir, file), "utf8"),
        );
        for (const { path: specifier } of imports) {
          if (!specifier.startsWith(".")) continue;
          const target = path.join(rootDir, path.dirname(file), specifier);
          expect(
            existsSync(`${target}.js`) || existsSync(`${target}.jsx`),
            `${file} imports ${specifier}`,
          ).toBe(true);
        }
      }
    },
  );
});

it("mounts a handler the Pages Router calls", async () => {
  const { rootDir } = await project({ router: "pages" });
  const route = await readFile(
    path.join(rootDir, "pages/api/upload.ts"),
    "utf8",
  );
  expect(route).toContain(
    "export default toNextJsPagesHandler(uploadRouter.handlers)",
  );
});

it.each(["image", "document", "file"])(
  "add-route's %s snippet builds a route",
  async (type) => {
    const { createUploadConfig } = await import("../../../pushduck/src/server");
    const { upload } = createUploadConfig()
      .provider("aws", {
        bucket: "b",
        region: "us-east-1",
        accessKeyId: "k",
        secretAccessKey: "s",
      })
      .build();
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- running the snippet is the test
    const build = new Function(
      "upload",
      `return upload.createRouter({\n${generateRouteConfig("avatar", type)}\n});`,
    );
    expect(build(upload).getRouteNames()).toEqual(["avatar"]);
  },
);
