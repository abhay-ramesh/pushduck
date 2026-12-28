import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { detectPackageManager } from "./package-manager";

let root: string;
let app: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "pushduck-pm-"));
  app = join(root, "apps/web");
  mkdirSync(app, { recursive: true });
  writeFileSync(join(app, "package.json"), "{}");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("detectPackageManager", () => {
  it.each([
    ["bun.lock", "bun"],
    ["pnpm-lock.yaml", "pnpm"],
    ["yarn.lock", "yarn"],
    ["package-lock.json", "npm"],
  ] as const)("%s means %s", async (file, manager) => {
    writeFileSync(join(app, file), "");
    expect(await detectPackageManager(app)).toBe(manager);
  });

  it("looks in the workspace root", async () => {
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({ workspaces: ["apps/*"] }),
    );
    writeFileSync(join(root, "bun.lock"), "");
    expect(await detectPackageManager(app)).toBe("bun");
  });

  it("ignores a stray lockfile above the project", async () => {
    writeFileSync(join(root, "pnpm-lock.yaml"), "");
    expect(await detectPackageManager(app)).toBe("npm");
  });
});
