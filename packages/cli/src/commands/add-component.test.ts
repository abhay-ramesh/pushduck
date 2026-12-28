import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";

const spawned = vi.hoisted(() => ({ calls: [] as string[][], exitCode: 0 }));

vi.mock("execa", () => ({
  execa: async (command: string, args: string[]) => {
    spawned.calls.push([command, ...args]);
    return { exitCode: spawned.exitCode };
  },
}));
const manager = vi.hoisted(() => ({ name: "npm" }));
vi.mock("detect-package-manager", () => ({ detect: async () => manager.name }));

const { addComponentCommand } = await import("./add-component");

beforeEach(() => {
  spawned.calls = [];
  spawned.exitCode = 0;
  manager.name = "npm";
  process.exitCode = 0;
});
afterEach(() => {
  process.exitCode = 0;
});

describe("pushduck add", () => {
  it("installs from the published registry through shadcn", async () => {
    await addComponentCommand("upload-dropzone");
    expect(spawned.calls).toEqual([
      [
        "npx",
        "--yes",
        "shadcn@latest",
        "add",
        "https://pushduck.org/r/upload-dropzone.json",
      ],
    ]);
  });

  it("honours --registry and --path", async () => {
    await addComponentCommand("file-list", {
      registry: "http://localhost:3333/r/",
      path: "src/uploads",
    });
    expect(spawned.calls[0].slice(-3)).toEqual([
      "http://localhost:3333/r/file-list.json",
      "--path",
      "src/uploads",
    ]);
  });

  it.each([
    ["pnpm", ["pnpm", "dlx"]],
    ["yarn", ["yarn", "dlx"]],
    ["bun", ["bunx", "shadcn@latest"]],
  ])(
    "runs shadcn with the project's package manager (%s)",
    async (name, start) => {
      manager.name = name;
      await addComponentCommand("file-list");
      expect(spawned.calls[0].slice(0, 2)).toEqual(start);
    },
  );

  it("exits non-zero when shadcn does", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    spawned.exitCode = 1;
    await addComponentCommand("nope");
    expect(process.exitCode).toBe(1);
  });
});
