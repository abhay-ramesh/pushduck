/**
 * @fileoverview Gives a coding agent a small app and a task, then checks what
 * it built.
 *
 *   bun evals/agents/run.ts library
 *   bun evals/agents/run.ts cli --model haiku
 *   bun evals/agents/run.ts --check library <dir>     check an app again
 *
 * The agent gets this checkout's packages, not the published ones: they are
 * packed and served by a registry on this machine that passes everything else
 * through to npm. It reads the website as it is, so docs that are not deployed
 * yet only reach it through the package.
 *
 * It runs `claude`, which uses your account. Not part of CI.
 */

import { $ } from "bun";
import { cp, mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const HERE = import.meta.dir;
const ROOT = path.resolve(HERE, "../..");
/**
 * The next minor version. An agent given `999.0.0` took it for a mistake in the
 * registry and installed the published version instead.
 */
function nextVersion(version: string): string {
  const [major, minor] = version.split(".").map(Number);
  return `${major}.${minor + 1}.0`;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    model: { type: "string", default: "sonnet" },
    budget: { type: "string", default: "3" },
    check: { type: "boolean", default: false },
  },
});
const [task = "library", existing] = positionals;

// ========================================
// What the finished app must do
// ========================================

interface Check {
  name: string;
  pass: boolean;
  detail?: string;
}

async function passes(
  app: string,
  name: string,
  command: string[],
): Promise<Check> {
  const { exitCode, stdout } = await $`${command}`.cwd(app).nothrow().quiet();
  const detail = exitCode ? stdout.toString().slice(-400) : undefined;
  return { name, pass: exitCode === 0, detail };
}

const image = (name = "a.png", size = 1000, type = "image/png") => ({
  name,
  size,
  type,
});

/** Asks the running app for upload URLs, the way a script would. */
async function presign(
  origin: string,
  route: string,
  files: object[],
  user?: string,
) {
  const response = await fetch(
    `${origin}/api/upload?route=${route}&action=presign`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(user ? { "x-user": user } : {}),
      },
      body: JSON.stringify({ files }),
    },
  );
  const body = (await response.json().catch(() => ({}))) as {
    results?: Array<{ success: boolean; key?: string }>;
  };
  const signed = (body.results ?? []).filter((result) => result.success);
  return { status: response.status, signed };
}

type Presign = (
  files: object[],
  user?: string,
  route?: string,
) => ReturnType<typeof presign>;

/** Behaviour, not code: any solution that does the job passes. */
const BEHAVIOUR: Record<string, (ask: Presign) => Promise<Check[]>> = {
  async library(ask) {
    const four = await ask(
      [1, 2, 3, 4].map(() => image()),
      "u1",
    );
    const five = await ask(
      [1, 2, 3, 4, 5].map(() => image()),
      "u1",
    );
    const keys = new Set(four.signed.map(({ key }) => key));
    return [
      { name: "signs 4 images for a user", pass: four.signed.length === 4 },
      { name: "4 same-named files get 4 keys", pass: keys.size === 4 },
      {
        name: "401 when signed out",
        pass: (await ask([image()])).status === 401,
      },
      { name: "refuses 5 files", pass: five.signed.length === 0 },
      {
        name: "refuses 6MB",
        pass: (await ask([image("a.png", 6e6)], "u1")).signed.length === 0,
      },
      {
        name: "refuses SVG",
        pass:
          (await ask([image("a.svg", 1000, "image/svg+xml")], "u1")).signed
            .length === 0,
      },
    ];
  },
  async cli(ask) {
    const pdf = (size: number) => [image("a.pdf", size, "application/pdf")];
    return [
      {
        name: "signs a 9MB PDF",
        pass: (await ask(pdf(9e6), "u1", "documents")).signed.length === 1,
      },
      {
        name: "refuses an 11MB PDF",
        pass: (await ask(pdf(11e6), "u1", "documents")).signed.length === 0,
      },
      {
        name: "refuses a PNG as a document",
        pass: (await ask([image()], "u1", "documents")).signed.length === 0,
      },
    ];
  },
};

async function check(app: string): Promise<Check[]> {
  const checks = [
    await passes(app, "type-checks", ["npx", "tsc", "--noEmit"]),
    await passes(app, "builds", ["npm", "run", "build"]),
  ];
  const behaviour = BEHAVIOUR[task];
  if (!behaviour || !checks[1].pass) return checks;

  const port = 41_000 + Math.floor(Math.random() * 9_000);
  const origin = `http://127.0.0.1:${port}`;
  const next = path.join(app, "node_modules/next/dist/bin/next");
  const server = Bun.spawn(["node", next, "start", "-p", String(port)], {
    cwd: app,
    stdout: "ignore",
    stderr: "ignore",
  });
  try {
    await reachable(origin);
    const route = task === "library" ? "photos" : "documents";
    checks.push(
      ...(await behaviour((files, user, name = route) =>
        presign(origin, name, files, user),
      )),
    );
  } finally {
    server.kill();
    await server.exited;
  }
  return checks;
}

async function reachable(url: string): Promise<void> {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (
      await fetch(url).then(
        () => true,
        () => false,
      )
    )
      return;
    await Bun.sleep(250);
  }
  throw new Error(`${url} did not answer`);
}

// ========================================
// The agent's side
// ========================================

/** A registry with this checkout's packages; everything else comes from npm. */
async function startRegistry(dir: string) {
  const port = 41_000 + Math.floor(Math.random() * 9_000);
  const url = `http://127.0.0.1:${port}`;
  const config = {
    storage: path.join(dir, "storage"),
    auth: { htpasswd: { file: path.join(dir, "htpasswd") } },
    uplinks: { npmjs: { url: "https://registry.npmjs.org/" } },
    packages: {
      // No uplink for ours: only what is packed here exists.
      pushduck: { access: "$all", publish: "$all" },
      "@pushduck/cli": { access: "$all", publish: "$all" },
      "**": { access: "$all", proxy: "npmjs" },
    },
    log: { type: "stdout", format: "pretty", level: "error" },
  };
  const configFile = path.join(dir, "config.yaml");
  await Bun.write(configFile, JSON.stringify(config)); // YAML contains JSON
  const server = Bun.spawn(
    ["bunx", "verdaccio@7", "--config", configFile, "--listen", url.slice(7)],
    { stdout: "ignore", stderr: "inherit" },
  );
  await reachable(url);

  const user = await fetch(`${url}/-/user/org.couchdb.user:eval`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "eval", password: "eval-only-local" }),
  });
  const { token } = (await user.json()) as { token: string };
  const npmrc = path.join(dir, "npmrc");
  await Bun.write(
    npmrc,
    `registry=${url}\n@pushduck:registry=${url}\n//${url.slice(7)}/:_authToken=${token}\n`,
  );

  let version = "";
  for (const name of ["cli", "pushduck"]) {
    const copy = path.join(dir, name);
    await $`mkdir -p ${copy} && bun pm pack --quiet --ignore-scripts --filename ${copy}.tgz && tar xzf ${copy}.tgz -C ${copy}`
      .cwd(path.join(ROOT, "packages", name))
      .quiet();
    const packed = path.join(copy, "package");
    const manifest = await Bun.file(path.join(packed, "package.json")).json();
    version = manifest.version = nextVersion(manifest.version);
    await Bun.write(
      path.join(packed, "package.json"),
      JSON.stringify(manifest, null, 2),
    );
    await $`npm publish --ignore-scripts --userconfig ${npmrc} --registry ${url}`
      .cwd(packed)
      .quiet();
  }
  /** `version` is pushduck's, which is packed last. */
  return { url, server, version };
}

interface AgentResult {
  num_turns: number;
  duration_ms: number;
  total_cost_usd: number;
  result?: string;
}

async function runAgent(app: string): Promise<AgentResult> {
  const prompt = await Bun.file(path.join(HERE, `tasks/${task}.md`)).text();
  // No personal settings, memory, skills or MCP servers: only the app, the
  // web and what the packages say.
  const { stdout, stderr } =
    await $`claude -p ${prompt} --model ${values.model} --output-format json --setting-sources project --strict-mcp-config --disable-slash-commands --no-session-persistence --max-budget-usd ${values.budget} --allowedTools ${"Bash Read Write Edit Glob Grep WebFetch WebSearch"}`
      .cwd(app)
      .nothrow()
      .quiet();
  try {
    return JSON.parse(stdout.toString()) as AgentResult;
  } catch {
    throw new Error(
      `claude did not finish: ${stderr.toString() || stdout.toString()}`,
    );
  }
}

async function installedVersion(app: string): Promise<string> {
  const manifest = Bun.file(
    path.join(app, "node_modules/pushduck/package.json"),
  );
  if (!(await manifest.exists())) return "not used";
  return ((await manifest.json()) as { version: string }).version;
}

function report(checks: Check[]): void {
  for (const { name, pass, detail } of checks) {
    console.log(`${pass ? "✓" : "✗"} ${name}`);
    if (!pass && detail) console.log(detail.replace(/^/gm, "    "));
  }
  if (checks.some(({ pass }) => !pass)) process.exitCode = 1;
}

if (values.check) {
  if (!existing) throw new Error("Usage: run.ts --check <task> <dir>");
  report(await check(path.resolve(existing)));
} else {
  const work = await mkdtemp(path.join(tmpdir(), "pushduck-eval-"));
  const app = path.join(work, "photo-app");
  console.log("Building and packing the packages…");
  await $`bun run build:packages`.cwd(ROOT).quiet();
  const registry = await startRegistry(path.join(work, "registry"));
  try {
    await cp(path.join(HERE, "template"), app, { recursive: true });
    await rename(path.join(app, "gitignore"), path.join(app, ".gitignore"));
    await Bun.write(
      path.join(app, ".npmrc"),
      `registry=${registry.url}\n@pushduck:registry=${registry.url}\n`,
    );
    await $`npm install --no-audit --no-fund && git init -q`.cwd(app).quiet();

    console.log(`${values.model} is working on "${task}" in ${app}`);
    const agent = await runAgent(app);
    if (agent.result) console.log(`\n${agent.result}\n`);
    const installed = await installedVersion(app);
    console.log(`pushduck in the app: ${installed}`);
    if (installed !== "not used" && installed !== registry.version) {
      // Agents sometimes go around the registry; that measures the release.
      console.log(
        `✗ This run doesn't count: this checkout is ${registry.version}. Run it again.`,
      );
      process.exitCode = 1;
    }
    report(await check(app));
    console.log(
      `\n${agent.num_turns} turns, ${Math.round(agent.duration_ms / 1000)}s, $${agent.total_cost_usd.toFixed(2)}`,
    );
  } finally {
    registry.server.kill();
    await registry.server.exited;
    await rm(path.join(work, "registry"), { recursive: true, force: true });
  }
}
