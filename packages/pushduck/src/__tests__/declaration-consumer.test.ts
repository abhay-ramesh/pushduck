/**
 * @fileoverview A consumer that emits declarations can name every pushduck
 * type it exports.
 *
 * Monorepo packages and libraries compile with `declaration: true`, so every
 * exported binding's inferred type is printed into the consumer's own `.d.ts`.
 * pushduck's declarations are bundled into hashed chunks
 * (`dist/index-<hash>.d.mts`) that the exports map does not expose, so a type
 * declared in a chunk is only nameable if a public entry re-exports it. When
 * none does, the consumer gets
 *
 *   TS2742: The inferred type of 'config' cannot be named without a reference
 *   to '../node_modules/pushduck/dist/index-<hash>.mjs'. This is likely not
 *   portable. A type annotation is necessary.
 *
 * and the only annotation available is `any` — which is how a real app ended
 * up with `export const { s3, config }: { s3: any; config: any } = ...` and
 * two dozen lint suppressions downstream.
 *
 * Nothing inside this repo can see the failure: the library's own type-check
 * resolves source files, not the published chunks. So this compiles
 * `fixtures/declaration-consumer` the way an installed copy is compiled —
 * against `dist`, through the exports map, under each resolution mode a
 * consumer might use — and asserts the compiler reports nothing. It does so
 * with TypeScript 5 as well as the version this repo uses, because consumers
 * upgrade on their own schedule.
 *
 * Needs a build, so it skips when `dist` is absent, like `packaging.test.ts`.
 */

import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, describe, expect, it, setDefaultTimeout } from "bun:test";

const PACKAGE_ROOT = resolve(__dirname, "../..");
const FIXTURE = resolve(__dirname, "fixtures/declaration-consumer");
const built = existsSync(join(PACKAGE_ROOT, "dist"));

if (!built) {
  console.warn(
    "[declaration-consumer] dist/ not present — suite SKIPPED. Run `bun run build` first.",
  );
}

const COMPILERS = ["typescript-5", "typescript"].map((name) => {
  const manifest = Bun.resolveSync(`${name}/package.json`, __dirname);
  return {
    version: require(manifest).version as string,
    tsc: join(dirname(manifest), "bin/tsc"),
  };
});

/** The ways a consumer's compiler can resolve `pushduck/*`. */
const MODES = [
  { type: "module", module: "esnext", moduleResolution: "bundler" },
  { type: "module", module: "nodenext", moduleResolution: "nodenext" },
  { type: "commonjs", module: "nodenext", moduleResolution: "nodenext" },
];

const dirs: string[] = [];

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/**
 * A throwaway package with pushduck installed the way a package manager links
 * a workspace dependency: a symlink to the package root, so resolution goes
 * through its `package.json` exports exactly as it would from npm.
 */
function consumerPackage(type: string): string {
  const dir = mkdtempSync(join(tmpdir(), "pushduck-declarations-"));
  dirs.push(dir);
  cpSync(FIXTURE, dir, { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "consumer", private: true, type }),
  );
  mkdirSync(join(dir, "node_modules"));
  symlinkSync(PACKAGE_ROOT, join(dir, "node_modules/pushduck"), "dir");
  return dir;
}

/** Compiles `files` with declaration emit and returns what tsc printed. */
async function emitDeclarations(
  tsc: string,
  mode: (typeof MODES)[number],
  files: string[],
  options: Record<string, unknown> = {},
): Promise<string> {
  const dir = consumerPackage(mode.type);
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noUncheckedIndexedAccess: true,
        declaration: true,
        emitDeclarationOnly: true,
        // Consumers routinely set this; with it on, only the emitter's own
        // diagnostics remain, which is what this suite is about.
        skipLibCheck: true,
        target: "es2022",
        lib: ["es2022", "dom"],
        types: [],
        rootDir: ".",
        outDir: "out",
        module: mode.module,
        moduleResolution: mode.moduleResolution,
        ...options,
      },
      files: ["env.d.ts", ...files],
    }),
  );
  const child = Bun.spawn(["node", tsc, "--pretty", "false"], {
    cwd: dir,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return code === 0 ? "" : out + err;
}

// A full program over the published declarations takes a few seconds per
// compile, well past the default timeout.
setDefaultTimeout(60_000);

describe.skipIf(!built)("declaration emit in a consumer package", () => {
  for (const { version, tsc } of COMPILERS) {
    for (const mode of MODES) {
      const name = `TypeScript ${version}, ${mode.type}, moduleResolution ${mode.moduleResolution}`;

      it.concurrent(`${name}: names every inferred type`, async () => {
        const files = ["server.ts", "client.ts", "root.ts"];
        expect(await emitDeclarations(tsc, mode, files)).toBe("");
      });

      it.concurrent(
        `${name}: every build-result type can be written out`,
        async () => {
          const options = { isolatedDeclarations: true };
          expect(
            await emitDeclarations(tsc, mode, ["annotated.ts"], options),
          ).toBe("");
        },
      );
    }
  }
});
