import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";

const spawned = vi.hoisted(() => ({ calls: [] as string[][], exitCode: 0 }));

vi.mock("execa", () => ({
  execa: async (command: string, args: string[]) => {
    spawned.calls.push([command, ...args]);
    return { exitCode: spawned.exitCode };
  },
}));
const manager = vi.hoisted(() => ({ name: "npm" }));
vi.mock("../utils/package-manager", () => ({
  detectPackageManager: async () => manager.name,
}));

// A project shadcn is set up in, unless a test says otherwise.
const shadcn = vi.hoisted(() => ({ ready: true }));
vi.mock("node:fs", async (importActual) => ({
  ...(await importActual<typeof import("node:fs")>()),
  existsSync: () => shadcn.ready,
}));

const { addComponentCommand } = await import("./add-component");

beforeEach(() => {
  spawned.calls = [];
  spawned.exitCode = 0;
  manager.name = "npm";
  shadcn.ready = true;
  process.exitCode = 0;
});
afterEach(() => {
  process.exitCode = 0;
});

describe("pushduck add", () => {
  it("installs from the published registry through shadcn", async () => {
    await addComponentCommand(["upload-dropzone"]);
    expect(spawned.calls).toEqual([
      [
        "npx",
        "--yes",
        "shadcn@latest",
        "add",
        "--yes",
        "https://pushduck.org/r/upload-dropzone.json",
      ],
    ]);
  });

  it("adds several at once", async () => {
    await addComponentCommand(["file-list", "progress-bar"]);
    expect(spawned.calls[0].slice(-2)).toEqual([
      "https://pushduck.org/r/file-list.json",
      "https://pushduck.org/r/progress-bar.json",
    ]);
  });

  it("honours --registry and --path", async () => {
    await addComponentCommand(["file-list"], {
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
      await addComponentCommand(["file-list"]);
      expect(spawned.calls[0].slice(0, 2)).toEqual(start);
    },
  );

  it("without a terminal, fails when shadcn would stop to ask", async () => {
    shadcn.ready = false;
    await expect(addComponentCommand(["file-list"])).rejects.toMatchObject({
      code: "SHADCN_NOT_SET_UP",
      fix: expect.stringContaining("shadcn@latest init"),
    });
    expect(spawned.calls).toEqual([]);
  });

  it("exits non-zero when shadcn does", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    spawned.exitCode = 1;
    await addComponentCommand(["nope"]);
    expect(process.exitCode).toBe(1);
  });
});
