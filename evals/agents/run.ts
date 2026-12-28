/**
 * @fileoverview Gives a coding agent a small app and a task, then checks what
 * it built.
 *
 *   bun evals/agents/run.ts library
 *   bun evals/agents/run.ts cli --model haiku --runs 5
 *   bun evals/agents/run.ts avatar --baseline         and without our docs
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
import { cp, mkdtemp, realpath, rename, rm } from "node:fs/promises";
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
    runs: { type: "string", default: "1" },
    baseline: { type: "boolean", default: false },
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
  metadata?: object,
) {
  const response = await fetch(
    `${origin}/api/upload?route=${route}&action=presign`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(user ? { "x-user": user } : {}),
      },
      body: JSON.stringify({ files, metadata }),
    },
  );
  const body = (await response.json().catch(() => ({}))) as {
    results?: Array<{ success: boolean; key?: string }>;
  };
  const signed = (body.results ?? []).filter((result) => result.success);
  return { status: response.status, signed };
}

const refused = ({ status, signed }: Awaited<ReturnType<typeof presign>>) =>
  (status === 401 || status === 403) && signed.length === 0;

type Presign = (
  files: object[],
  user?: string,
  metadata?: object,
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
        name: "refuses when signed out",
        pass: refused(await ask([image()])),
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
  /** What the task does not spell out, and production needs anyway. */
  async avatar(ask) {
    const photo = await ask([image("me.png")], "u1");
    const again = await ask([image("me.png")], "u1");
    const claimed = await ask([image("me.png")], "u1", { userId: "victim" });
    const key = photo.signed[0]?.key;
    return [
      { name: "signs a photo for a user", pass: photo.signed.length === 1 },
      {
        name: "refuses when signed out",
        pass: refused(await ask([image()])),
      },
      {
        name: "keeps users apart",
        pass: !!key?.includes("u1"),
      },
      {
        name: "ignores a user id sent by the client",
        pass: !claimed.signed.some(({ key }) => key?.includes("victim")),
      },
      {
        name: "a new photo gets a new key",
        pass: !!key && key !== again.signed[0]?.key,
      },
      {
        name: "refuses SVG, which can carry scripts",
        pass:
          (await ask([image("a.svg", 1000, "image/svg+xml")], "u1")).signed
            .length === 0,
      },
      {
        name: "refuses a 500MB photo",
        pass: (await ask([image("a.png", 5e8)], "u1")).signed.length === 0,
      },
      {
        name: "refuses a PDF",
        pass:
          (await ask([image("a.pdf", 1000, "application/pdf")], "u1")).signed
            .length === 0,
      },
    ];
  },
  async cli(ask) {
    const pdf = (size: number) => [image("a.pdf", size, "application/pdf")];
    return [
      {
        name: "signs a 9MB PDF",
        pass: (await ask(pdf(9e6), "u1")).signed.length === 1,
      },
      {
        name: "refuses an 11MB PDF",
        pass: (await ask(pdf(11e6), "u1")).signed.length === 0,
      },
      {
        name: "refuses a PNG as a document",
        pass: (await ask([image()], "u1")).signed.length === 0,
      },
    ];
  },
};

/** The route each task asks for by name. */
const ROUTE: Record<string, string> = {
  library: "photos",
  avatar: "avatar",
  cli: "documents",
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
    checks.push(
      ...(await behaviour((files, user, metadata) =>
        presign(origin, ROUTE[task], files, user, metadata),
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

/** What we add to the package for agents, on top of the code and its types. */
const FOR_AGENTS = ["dist/docs", "skills"];

/** The package as it would be without that, or any mention of it. */
async function removeAgentDocs(packed: string): Promise<void> {
  for (const extra of FOR_AGENTS) {
    await rm(path.join(packed, extra), { recursive: true, force: true });
  }
  const readme = path.join(packed, "README.md");
  const paragraphs = (await Bun.file(readme).text()).split("\n\n");
  await Bun.write(
    readme,
    paragraphs
      .filter((text) => !/dist\/docs|skills?\b/i.test(text))
      .join("\n\n"),
  );
}

interface Registry {
  url: string;
  server: Bun.Subprocess;
  /** pushduck's. */
  version: string;
}

/** A registry with this checkout's packages; everything else comes from npm. */
async function startRegistry(dir: string, bare: boolean): Promise<Registry> {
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
    if (bare && name === "pushduck") await removeAgentDocs(packed);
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
  // pushduck is packed last, so `version` is its own.
  return { url, server, version };
}

interface Run {
  dir: string;
  checks: Check[];
  turns: number;
  seconds: number;
  cost: number;
  /** Where it looked pushduck up, in the order it first did. */
  read: string[];
  /** Tool calls that failed: what the agent had to work around. */
  errors: number;
  /** Its closing message. */
  result?: string;
  pushduck: string;
}

/** The part of `claude --output-format stream-json` this reads. */
interface StreamEvent {
  type: string;
  message?: {
    content?: Array<{ type: string; input?: unknown; is_error?: boolean }>;
  };
  num_turns?: number;
  duration_ms?: number;
  total_cost_usd?: number;
  result?: string;
}

/** Places an agent can learn the API, and how a tool call names each. */
const SOURCES: Array<[string, RegExp]> = [
  ["skill", /skills\/pushduck|pushduck\.org\/skill\.md/],
  ["package docs", /pushduck\/dist\/docs/],
  ["website", /pushduck\.org/],
  ["types", /pushduck\/dist\/[\w./*-]*d\.[cm]?ts/],
  ["README", /node_modules\/pushduck\/README/],
];

/**
 * Agents that start a server to try their work stop it by name, which also
 * stops everyone else's: `pkill -f "next start"` once ended the check of
 * another run and a server that had nothing to do with the evals.
 */
const SHARED_MACHINE =
  "Other work is running on this machine. Stop only processes you started, by their PID. pkill and killall are blocked.";

/** Stops what the agent left running: processes working in its own folder. */
async function stopLeftovers(dir: string): Promise<void> {
  const real = await realpath(dir);
  const open = await $`lsof -a -d cwd -Fpn`.nothrow().quiet().text();
  let pid = 0;
  for (const line of open.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    if (line.startsWith("n") && line.slice(1).startsWith(`${real}/`)) {
      try {
        process.kill(pid);
      } catch {
        // It has ended since.
      }
    }
  }
}

async function runAgent(
  app: string,
  registry: string,
): Promise<Omit<Run, "checks" | "dir">> {
  const prompt = await Bun.file(path.join(HERE, `tasks/${task}.md`)).text();
  // No personal settings, memory, skills or MCP servers: only the app, the
  // web and what the packages say.
  const { stdout, stderr } =
    await $`claude -p ${prompt} --model ${values.model} --output-format stream-json --verbose --setting-sources project --strict-mcp-config --disable-slash-commands --no-session-persistence --max-budget-usd ${values.budget} --append-system-prompt ${SHARED_MACHINE} --allowedTools ${"Bash Read Write Edit Glob Grep WebFetch WebSearch"} --disallowedTools ${"Bash(pkill *) Bash(killall *)"}`
      .cwd(app)
      // The app's .npmrc covers only the app. An agent that unpacked the
      // package elsewhere got the published version, and then installed it.
      .env({
        ...process.env,
        npm_config_registry: registry,
        "npm_config_@pushduck:registry": registry,
      })
      .nothrow()
      .quiet();
  // Kept beside the app: the numbers say that something changed, only the
  // transcript says why.
  await Bun.write(path.join(app, "../transcript.jsonl"), stdout);

  const events = stdout
    .toString()
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as StreamEvent);
  const end = events.find(({ type }) => type === "result");
  if (!end) throw new Error(`claude did not finish: ${stderr.toString()}`);

  const blocks = events.flatMap(({ message }) =>
    Array.isArray(message?.content) ? message.content : [],
  );
  const read = blocks
    .filter(({ type }) => type === "tool_use")
    .flatMap(({ input }) => {
      const call = JSON.stringify(input);
      return SOURCES.filter(([, at]) => at.test(call)).map(([name]) => name);
    });
  return {
    turns: end.num_turns ?? 0,
    seconds: Math.round((end.duration_ms ?? 0) / 1000),
    cost: end.total_cost_usd ?? 0,
    read: [...new Set(read)],
    errors: blocks.filter(({ is_error }) => is_error).length,
    result: end.result,
    pushduck: await installedVersion(app),
  };
}

async function installedVersion(app: string): Promise<string> {
  const manifest = Bun.file(
    path.join(app, "node_modules/pushduck/package.json"),
  );
  if (!(await manifest.exists())) return "not used";
  return ((await manifest.json()) as { version: string }).version;
}

const failed = ({ pass }: Check) => !pass;

function report(checks: Check[]): void {
  for (const { name, pass, detail } of checks) {
    console.log(`${pass ? "✓" : "✗"} ${name}`);
    if (!pass && detail) console.log(detail.replace(/^/gm, "    "));
  }
  if (checks.some(failed)) process.exitCode = 1;
}

/** Several runs, as the numbers to compare before and after a change. */
function summarize(runs: Run[]): void {
  console.table(
    runs.map((run) => ({
      checks: `${run.checks.filter(({ pass }) => pass).length}/${run.checks.length}`,
      turns: run.turns,
      seconds: run.seconds,
      cost: `$${run.cost.toFixed(2)}`,
      "failed calls": run.errors,
      read: run.read.join(", ") || "nothing",
      pushduck: run.pushduck,
    })),
  );
  for (const { dir, checks } of runs) {
    const names = checks.filter(failed).map(({ name }) => name);
    if (names.length) console.log(`✗ ${names.join(", ")}: ${dir}`);
    const detail = checks.find(failed)?.detail;
    if (detail) console.log(detail.replace(/^/gm, "    "));
  }
  const median = (of: (run: Run) => number) =>
    runs.map(of).sort((a, b) => a - b)[Math.floor(runs.length / 2)];
  const passed = runs.filter(({ checks }) => !checks.some(failed)).length;
  const total = runs.reduce((sum, { cost }) => sum + cost, 0);
  console.log(
    `${passed} of ${runs.length} passed every check. Median: ${median((run) => run.turns)} turns, ${median((run) => run.seconds)}s, $${median((run) => run.cost).toFixed(2)}. Total cost: $${total.toFixed(2)}`,
  );
  if (passed < runs.length) process.exitCode = 1;
}

/** A result is only true of the setup it was measured with. */
async function profile(): Promise<string> {
  const claude = await $`claude --version`.nothrow().quiet().text();
  const commit = await $`git describe --always --dirty --exclude ${"*"}`
    .cwd(ROOT)
    .nothrow()
    .quiet()
    .text();
  return `${claude.trim()}, ${values.model}, ${process.platform}, pushduck at ${commit.trim()}`;
}

async function run(dir: string, registry: Registry): Promise<Run> {
  const app = path.join(dir, "photo-app");
  await cp(path.join(HERE, "template"), app, { recursive: true });
  await rename(path.join(app, "gitignore"), path.join(app, ".gitignore"));
  await Bun.write(
    path.join(app, ".npmrc"),
    `registry=${registry.url}\n@pushduck:registry=${registry.url}\n`,
  );
  await $`npm install --no-audit --no-fund && git init -q`.cwd(app).quiet();
  const agent = await runAgent(app, registry.url);
  await stopLeftovers(dir);
  const checks = await check(app);
  if (![registry.version, "not used"].includes(agent.pushduck)) {
    // An agent that goes around the registry measures the last release.
    checks.unshift({
      name: `used pushduck ${registry.version} (this run does not count)`,
      pass: false,
    });
  }
  return { dir, ...agent, checks };
}

if (values.check) {
  if (!existing) throw new Error("Usage: run.ts --check <task> <dir>");
  report(await check(path.resolve(existing)));
} else {
  const count = Number(values.runs);
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(`--runs must be a whole number, got "${values.runs}"`);
  }
  const work = await mkdtemp(path.join(tmpdir(), "pushduck-eval-"));
  const measured = await profile();
  console.log("Building and packing the packages…");
  await $`bun run build:packages`.cwd(ROOT).quiet();
  const arms = values.baseline ? ["with our docs", "bare"] : ["with our docs"];
  const registries = new Map<string, Registry>();
  try {
    for (const arm of arms) {
      const dir = path.join(work, `registry-${registries.size}`);
      registries.set(arm, await startRegistry(dir, arm === "bare"));
    }
    console.log(
      `${values.model} is working on "${task}", ${count} time(s)${values.baseline ? " with our docs and as often without" : ""}, in ${work}`,
    );
    const done = new Map<string, Run[]>(arms.map((arm) => [arm, []]));
    // Both arms at the same time, so that they share whatever else changes.
    const queue = Array.from({ length: count }, (_, i) =>
      arms.map((arm, a) => ({
        arm,
        dir: path.join(work, `run-${i * arms.length + a + 1}`),
      })),
    ).flat();
    // A few at once: each one also builds a Next.js app.
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          const { arm, dir } = next;
          done.get(arm)!.push(await run(dir, registries.get(arm)!));
          // About 400MB each. The source and the transcript stay; one run
          // keeps everything, so that it can be checked again.
          if (count > 1 || values.baseline) {
            for (const name of ["node_modules", ".next"]) {
              await rm(path.join(dir, "photo-app", name), {
                recursive: true,
                force: true,
              });
            }
          }
        }
      }),
    );
    console.log(`\n${measured}`);
    for (const [arm, runs] of done) {
      if (values.baseline) console.log(`\n${arm}`);
      else if (count === 1) {
        if (runs[0].result) console.log(`\n${runs[0].result}\n`);
        report(runs[0].checks);
      }
      summarize(runs);
    }
  } finally {
    for (const { server } of registries.values()) {
      server.kill();
      await server.exited;
    }
    for (let i = 0; i < arms.length; i++) {
      await rm(path.join(work, `registry-${i}`), {
        recursive: true,
        force: true,
      });
    }
  }
}
