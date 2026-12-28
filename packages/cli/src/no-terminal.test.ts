/**
 * @fileoverview The CLI, run the way a coding agent or a CI job runs it: no
 * terminal, so nobody to answer a question.
 *
 * It used to ask anyway. `init` sat waiting for Enter (`--dry-run` included),
 * and commands that failed exited 0, so an agent could neither run it nor tell
 * that it had not worked. Each case here is a real process with its stdin
 * closed.
 */

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from "bun:test";

const ENTRY = resolve(import.meta.dir, "index.ts");
const R2_KEYS = {
  CLOUDFLARE_R2_ACCESS_KEY_ID: "key",
  CLOUDFLARE_R2_SECRET_ACCESS_KEY: "secret",
};

let cwd: string;
/** Apart from the project, since Bun keeps its cache there. */
const HOME = mkdtempSync(join(tmpdir(), "pushduck-home-"));
afterAll(() => rmSync(HOME, { recursive: true, force: true }));

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "pushduck-agent-"));
  write("package.json", JSON.stringify({ dependencies: { next: "16.0.0" } }));
  write("tsconfig.json", "{}");
  mkdirSync(join(cwd, "app"));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

const write = (file: string, content: string) =>
  writeFileSync(join(cwd, file), content);
const read = (file: string) => readFileSync(join(cwd, file), "utf8");

function pushduck(args: string[], env: Record<string, string> = {}) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ["--no-env-file", ENTRY, ...args],
    {
      cwd,
      encoding: "utf8",
      input: "",
      timeout: 20_000,
      env: { PATH: process.env.PATH, HOME, NO_COLOR: "1", ...env },
    },
  );
  return {
    status,
    stdout,
    stderr,
    json: () => JSON.parse(stdout) as Record<string, any>,
  };
}

describe("init", () => {
  const INIT = ["init", "--provider", "cloudflare-r2", "--skip-install"];

  it("sets up without asking, and lists what is left to fill in", () => {
    const result = pushduck([...INIT, "--bucket", "uploads", "--json"], {
      CLOUDFLARE_R2_ACCESS_KEY_ID: "key",
    });

    expect(result.status).toBe(0);
    const missing = [
      "CLOUDFLARE_R2_SECRET_ACCESS_KEY",
      "CLOUDFLARE_ACCOUNT_ID",
    ];
    expect(result.json()).toMatchObject({ ok: true, missingEnv: missing });
    const env = read(".env.local");
    expect(env).toContain("R2_BUCKET=uploads\n");
    for (const name of missing) expect(env).toContain(`${name}=\n`);
    for (const { path } of result.json().files) {
      expect(existsSync(join(cwd, path)), path).toBe(true);
    }
  });

  describe("with a bucket that answers", () => {
    /** A bucket that keeps its CORS rules, or refuses to show them. */
    function bucket(options: { cors: "allowed" | "refused" }) {
      let rules = "";
      const server = Bun.serve({
        port: 0,
        async fetch(request) {
          if (!new URL(request.url).searchParams.has("cors")) {
            return new Response();
          }
          if (options.cors === "refused") {
            return new Response("<Error><Code>AccessDenied</Code></Error>", {
              status: 403,
            });
          }
          if (request.method === "PUT") {
            rules = await request.text();
            return new Response();
          }
          return rules
            ? new Response(rules)
            : new Response(
                "<Error><Code>NoSuchCORSConfiguration</Code></Error>",
                { status: 404 },
              );
        },
      });
      return { server, rules: () => rules };
    }

    /** Not `spawnSync`: the bucket answers from this process. */
    async function init(port: number, ...args: string[]) {
      const child = Bun.spawn(
        [
          process.execPath,
          "--no-env-file",
          ENTRY,
          ...INIT,
          "--json",
          // As flags, so the CORS step can't find them in the environment.
          ...["--bucket", "b", "--account-id", "a"],
          ...["--endpoint", `http://127.0.0.1:${port}`],
          ...args,
        ],
        {
          cwd,
          stdout: "pipe",
          stderr: "ignore",
          env: {
            PATH: process.env.PATH,
            HOME,
            ...R2_KEYS,
          },
        },
      );
      const out = await new Response(child.stdout).text();
      return { status: await child.exited, json: JSON.parse(out) };
    }
    const ORIGIN = "http://localhost:3000";

    it("--allow-origin lets the browser upload, so no step is left for it", async () => {
      const { server, rules } = bucket({ cors: "allowed" });
      const { status, json } = await init(
        server.port!,
        "--allow-origin",
        ORIGIN,
      );
      await server.stop(true);

      expect(status).toBe(0);
      expect(json.cors).toEqual({ applied: true, added: [ORIGIN] });
      expect(rules()).toContain(`<AllowedOrigin>${ORIGIN}</AllowedOrigin>`);
      expect(json.next[0]).toStartWith("Run ");
    });

    it("leaves the bucket alone without it, and says what to run", async () => {
      const { server, rules } = bucket({ cors: "allowed" });
      const { json } = await init(server.port!);
      await server.stop(true);

      expect(rules()).toBe("");
      expect(json.cors).toBeUndefined();
      expect(json.next[0]).toContain(`cors apply --origin ${ORIGIN}`);
    });

    it("still sets up when the key may not change the bucket", async () => {
      const { server } = bucket({ cors: "refused" });
      const { status, json } = await init(
        server.port!,
        "--allow-origin",
        ORIGIN,
      );
      await server.stop(true);

      expect(status).toBe(0);
      expect(json.cors).toMatchObject({ applied: false });
      expect(json.next[0]).toContain(`cors apply --origin ${ORIGIN}`);
    });
  });

  it("names the flag when it cannot know the provider", () => {
    const result = pushduck(["init", "--json"]);
    expect(result.status).toBe(2);
    expect(result.json().error).toMatchObject({
      code: "PROVIDER_REQUIRED",
      fix: expect.stringContaining("--provider"),
      choices: expect.arrayContaining(["aws", "cloudflare-r2"]),
    });
  });

  it("finds the provider from the credentials in .env.local", () => {
    write(
      ".env.local",
      "AWS_ACCESS_KEY_ID=k\nAWS_SECRET_ACCESS_KEY=s\nS3_BUCKET=b\n",
    );
    const result = pushduck(["init", "--dry-run", "--json"]);
    expect(result.json()).toMatchObject({
      provider: "aws",
      missingEnv: ["AWS_REGION"],
    });
  });

  it("--dry-run changes nothing and lists exactly what a run writes", () => {
    const args = [...INIT, "--api-path", "/api/files", "--json"];
    const before = readdirSync(cwd, { recursive: true });
    const dry = pushduck([...args, "--dry-run"]);
    expect(dry.status).toBe(0);
    expect(readdirSync(cwd, { recursive: true })).toEqual(before);

    const real = pushduck(args);
    expect(dry.json().files).toEqual(real.json().files);
    expect(existsSync(join(cwd, "app/api/files/route.ts"))).toBe(true);
    expect(read("lib/upload-client.ts")).toContain('endpoint: "/api/files"');
  });

  it("can run twice, and will not overwrite an edited file without --force", () => {
    pushduck(INIT);
    expect(
      pushduck([...INIT, "--json"])
        .json()
        .files.every((f: { action: string }) => f.action === "unchanged"),
    ).toBe(true);

    write("lib/upload-config.ts", "// mine\n");
    expect(pushduck([...INIT, "--json", "--dry-run"]).json()).toMatchObject({
      needsForce: true,
    });
    const refused = pushduck([...INIT, "--json"]);
    expect(refused.status).toBe(1);
    expect(refused.json().error).toMatchObject({
      code: "FILES_EXIST",
      files: ["lib/upload-config.ts"],
      fix: expect.stringContaining("--force"),
    });
    expect(read("lib/upload-config.ts")).toBe("// mine\n");

    expect(pushduck([...INIT, "--force"]).status).toBe(0);
    expect(read("lib/upload-config.ts")).toContain("createUploadConfig");
  });

  it("keeps .env.local out of git", () => {
    spawnSync("git", ["init", "-q"], { cwd });
    write(".gitignore", "node_modules");
    pushduck(INIT);
    expect(read(".gitignore")).toBe("node_modules\n\n.env.local\n");
    pushduck(INIT);
    expect(read(".gitignore")).toBe("node_modules\n\n.env.local\n");
  });

  it("points coding agents at the installed docs, in the file they read", () => {
    write("CLAUDE.md", "# Rules\n\nBe kind.");
    pushduck(INIT);
    expect(existsSync(join(cwd, "AGENTS.md"))).toBe(false);
    const first = read("CLAUDE.md");
    expect(first).toStartWith("# Rules\n\nBe kind.\n\n<!-- BEGIN:pushduck -->");
    expect(first).toContain("node_modules/pushduck/dist/docs/llms.txt");

    // Again, for another path: the block changes, the rest does not.
    write("CLAUDE.md", `${first}\nAfter.\n`);
    pushduck([...INIT, "--api-path", "/api/files", "--force"]);
    expect(read("CLAUDE.md")).toBe(
      `${first.replace("app/api/upload/route.ts", "app/api/files/route.ts")}\nAfter.\n`,
    );
  });

  it("--skip-agents leaves AGENTS.md out", () => {
    pushduck([...INIT, "--skip-agents"]);
    expect(existsSync(join(cwd, "AGENTS.md"))).toBe(false);
  });

  it("leaves variables that are already set alone, even similar ones", () => {
    write(".env.local", "OLD_R2_BUCKET=x\nCLOUDFLARE_ACCOUNT_ID=abc\n");
    pushduck([...INIT, "--bucket", "uploads"]);
    const env = read(".env.local");
    expect(env).toContain("\nR2_BUCKET=uploads\n");
    expect(env.match(/CLOUDFLARE_ACCOUNT_ID=/g)).toHaveLength(1);
  });

  it("fails for a framework it does not set up, and says where to go", () => {
    write("package.json", JSON.stringify({ dependencies: { vue: "3" } }));
    const result = pushduck([...INIT, "--json"]);
    expect(result.status).toBe(1);
    expect(result.json().error.fix).toContain("pushduck.org/docs/quick-start");
  });

  it.each([
    [["--provider", "s3"]],
    [["--api-path", "../../etc"]],
    [["--no-such-flag"]],
  ])("exits 2 for %j", (args) => {
    expect(
      pushduck(["init", "--skip-install", "--provider", "aws", ...args]).status,
    ).toBe(2);
  });
});

describe("test and cors", () => {
  it("name the variables that are missing", () => {
    pushduck(["init", "--provider", "cloudflare-r2", "--skip-install"]);
    for (const args of [
      ["test"],
      ["cors", "check", "--origin", "http://localhost:3000"],
    ]) {
      const result = pushduck([...args, "--json"], R2_KEYS);
      expect(result.status).toBe(1);
      expect(result.json().error).toMatchObject({
        code: "CREDENTIALS_MISSING",
        provider: "cloudflare-r2",
        missingEnv: ["R2_BUCKET", "CLOUDFLARE_ACCOUNT_ID"],
      });
    }
  });

  it("test exits 1 when the bucket cannot be reached", () => {
    const result = pushduck(["test", "--json"], {
      MINIO_ACCESS_KEY_ID: "k",
      MINIO_SECRET_ACCESS_KEY: "s",
      MINIO_BUCKET: "b",
      MINIO_ENDPOINT: "http://127.0.0.1:1",
    });
    expect(result.status).toBe(1);
    expect(result.json()).toMatchObject({
      ok: false,
      error: { code: "STORAGE_UNREACHABLE" },
    });
  });

  describe("test, with a bucket that answers", () => {
    const ORIGIN = "http://localhost:3000";

    /** A MinIO that lets one origin in and refuses some methods to the key. */
    async function test(refused: string[], ...args: string[]) {
      const objects = new Set<string>();
      const server = Bun.serve({
        port: 0,
        fetch(request) {
          const { method, url, headers } = request;
          const { pathname } = new URL(url);
          const allowed = headers.get("origin") === ORIGIN;
          const cors: Record<string, string> = allowed
            ? {
                "access-control-allow-origin": ORIGIN,
                "access-control-allow-methods": "GET, PUT",
                "access-control-allow-headers": "*",
                "access-control-expose-headers": "ETag",
              }
            : {};
          if (method === "OPTIONS")
            return new Response(null, { headers: cors });
          // The CORS check's own upload is signed with a key nobody has.
          const probe = headers.get("authorization")?.includes("CORSCHECK");
          // A key for objects only may not look at the bucket (`HEAD /b`).
          const bucketOnly = /^\/b\/?$/.test(pathname);
          if (probe || bucketOnly || refused.includes(method)) {
            return new Response("<Error><Code>AccessDenied</Code></Error>", {
              status: 403,
              headers: cors,
            });
          }
          if (method === "PUT") objects.add(pathname);
          if (method === "DELETE") objects.delete(pathname);
          return new Response(null, {
            status: method === "DELETE" ? 204 : 200,
          });
        },
      });
      const child = Bun.spawn(
        [process.execPath, "--no-env-file", ENTRY, "test", "--json", ...args],
        {
          cwd,
          stdout: "pipe",
          stderr: "ignore",
          env: {
            PATH: process.env.PATH,
            HOME,
            MINIO_ACCESS_KEY_ID: "k",
            MINIO_SECRET_ACCESS_KEY: "s",
            MINIO_BUCKET: "b",
            MINIO_ENDPOINT: `http://127.0.0.1:${server.port}`,
          },
        },
      );
      const json = JSON.parse(await new Response(child.stdout).text());
      const status = await child.exited;
      await server.stop(true);
      return { status, json, objects: [...objects] };
    }

    it("passes when an upload would work, and leaves nothing behind", async () => {
      const { status, json, objects } = await test([]);
      expect(json).toMatchObject({ ok: true, cors: { ok: true } });
      expect(status).toBe(0);
      expect(objects).toEqual([]);
    });

    it("fails for an origin the bucket does not let in, with the fix", async () => {
      const app = "https://app.example.com";
      const { status, json } = await test([], "--origin", ORIGIN, app);
      expect(status).toBe(1);
      expect(json.error).toMatchObject({
        code: "CORS_BLOCKED",
        fix: `npx @pushduck/cli@latest cors apply --origin ${ORIGIN} ${app}`,
      });
    });

    it("needs only a key that may write, read and delete objects", async () => {
      const { json } = await test([]);
      expect(json.storage).toEqual([
        { name: "write a file", ok: true },
        { name: "read it back", ok: true },
        { name: "delete it", ok: true },
      ]);
    });

    it.each([
      ["PUT", "write a file"],
      ["HEAD", "read it back"],
      ["DELETE", "delete it"],
    ])("fails when the key may not %s", async (method, name) => {
      const { status, json, objects } = await test([method]);
      expect(status).toBe(1);
      expect(json.error.code).toBe("STORAGE_UNREACHABLE");
      expect(json.error.message).toContain(`cannot ${name}: access denied`);
      // What it could not delete, it names.
      for (const object of objects) {
        expect(json.error.message).toContain(object.slice("/b/".length));
      }
    });
  });
});

describe("add-route", () => {
  const ROUTE = "app/api/upload/route.ts";
  beforeEach(() => {
    pushduck(["init", "--provider", "aws", "--skip-install"]);
  });

  it("adds the route to the app's router", () => {
    const result = pushduck([
      "add-route",
      "avatarUpload",
      "--type",
      "image",
      "--max-size",
      "2MB",
      "--max-files",
      "1",
      "--json",
    ]);
    expect(result.json()).toEqual({
      ok: true,
      file: ROUTE,
      route: "avatarUpload",
    });
    expect(read(ROUTE)).toContain(
      `createRouter({\n  avatarUpload: upload\n    .image()\n    .maxSize("2MB")\n    .maxFiles(1)\n`,
    );
    expect(read(ROUTE)).toContain("  imageUpload: upload\n");
    // One sign-in check for every route, so there is one to replace.
    expect(read(ROUTE)).not.toContain(
      'NODE_ENV === "production") {\n        throw',
    );
    expect(read(ROUTE).match(/await requireUser\(\)/g)).toHaveLength(3);
  });

  it("refuses a name that is taken, and leaves the file alone", () => {
    const before = read(ROUTE);
    const result = pushduck([
      "add-route",
      "imageUpload",
      "--type",
      "image",
      "--json",
    ]);
    expect(result.status).toBe(1);
    expect(result.json().error.code).toBe("ROUTE_EXISTS");
    expect(read(ROUTE)).toBe(before);
  });

  it.each([
    [["add-route"], "NAME_REQUIRED"],
    [["add-route", "a"], "TYPE_REQUIRED"],
    [
      ["add-route", "a", "--type", "image", "--max-size", "big"],
      "INVALID_SIZE",
    ],
  ])("%j exits 2 with %s", (args, code) => {
    const result = pushduck([...args, "--json"]);
    expect(result.status).toBe(2);
    expect(result.json().error.code).toBe(code);
  });
});

/** The docs page listed flags that never existed (`--template`, `--cwd`). */
describe("docs/content/docs/api/cli.mdx", () => {
  const docs = readFileSync(
    resolve(import.meta.dir, "../../../docs/content/docs/api/cli.mdx"),
    "utf8",
  );
  const section = (command: string) =>
    docs.split(/^## /m).find((part) => part.startsWith(`\`${command}\``)) ?? "";
  const flags = (text: string) =>
    [...new Set(text.match(/--[a-z][a-z-]+/g))]
      .filter((flag) => flag !== "--help")
      .sort();

  it.each([
    ["init", [["init"]]],
    ["test", [["test"]]],
    ["add-route", [["add-route"]]],
    [
      "cors",
      [
        ["cors", "check"],
        ["cors", "apply"],
      ],
    ],
  ])("documents exactly the flags %s takes", (command, commands) => {
    const help = commands.map((args) => pushduck([...args, "--help"]).stdout);
    expect(flags(section(command))).toEqual(flags(help.join("\n")));
  });
});
