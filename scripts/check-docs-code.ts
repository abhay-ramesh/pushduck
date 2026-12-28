/**
 * Type-checks the code blocks in the docs, the READMEs and the agent skill
 * against pushduck's own source.
 *
 * Docs code is copied, by people and by coding agents, so a method that does
 * not exist is a bug shipped to everyone who trusts it. Eleven framework
 * guides once built their router with a function the library never had.
 *
 * A block is a fragment: it imports files that are not on the page and names
 * things the prose introduced. So this reports only what is wrong whatever
 * surrounds it: an export pushduck doesn't have, or a wrong call on a value
 * whose pushduck type is known from the block itself.
 *
 * It also holds every page to one name per credential.
 *
 *   bun scripts/check-docs-code.ts          check
 *   bun scripts/check-docs-code.ts --keep   and keep the extracted blocks
 */
import { Glob } from "bun";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
/** Inside the package, so blocks resolve the frameworks it is tested with. */
const OUT = join(ROOT, "packages/pushduck/.docs-code");

const SOURCES = [
  "README.md",
  "packages/pushduck/README.md",
  "skills/**/SKILL.md",
  "docs/content/docs/**/*.mdx",
];

/** Go and Python code is not type-checked here, but names its variables. */
const ENV_SOURCES = [...SOURCES, "packages/pushduck-*/README.md"];

/**
 * Variables the docs once used for the same credential. The CLI writes and
 * reads one name for each, so code copied from one page has to work with
 * variables set from another.
 */
const ENV_NAMES: Array<[RegExp, string]> = [
  [
    /(?<!\w)R2_(?:ACCESS_KEY_ID|SECRET_ACCESS_KEY)\b/g,
    "CLOUDFLARE_R2_ACCESS_KEY_ID and CLOUDFLARE_R2_SECRET_ACCESS_KEY",
  ],
  [/\b(?:CLOUDFLARE_)?R2_ACCOUNT_ID\b/g, "CLOUDFLARE_ACCOUNT_ID"],
  [/\bCLOUDFLARE_R2_BUCKET(?:_NAME)?\b/g, "R2_BUCKET"],
  [
    /\b(?:(?:AWS_)?S3_BUCKET_NAME|AWS_S3_BUCKET|AWS_BUCKET_NAME)\b/g,
    "S3_BUCKET",
  ],
  // AWS credentials handed to R2.
  [
    /cloudflareR2",\s*(?:\(\) => \()?\{[^}]*?\bAWS_\w+/g,
    "the CLOUDFLARE_* variables for R2",
  ],
];

/**
 * Errors that only mean "this block is a fragment": unknown names and
 * modules, and parameters whose type would have come from one of those.
 */
const FRAGMENT = new Set([
  1108, 1375, 1378, 2304, 2307, 2451, 2503, 2552, 2580, 2582, 2584, 2686, 2874,
  7005, 7006, 7016, 7026, 7031, 7034, 7053, 18004, 18046, 18047, 18048, 2882,
]);

/** Types a page's own framework or plugin changes, which React's don't know. */
const OTHER_LIBRARIES =
  /DetailedHTMLProps|on type '(Request<ParamsDictionary|FastifyRequest)/;

interface Block {
  file: string;
  line: number;
}

const parsers = {
  ts: new Bun.Transpiler({ loader: "ts" }),
  tsx: new Bun.Transpiler({ loader: "tsx" }),
};

/** How the block parses, or null for one that elides code with `...`. */
function dialect(code: string): "ts" | "tsx" | null {
  for (const loader of ["ts", "tsx"] as const) {
    try {
      parsers[loader].transformSync(code);
      return loader;
    } catch {
      // Try the other one.
    }
  }
  return null;
}

let skipped = 0;
/**
 * pushduck's own names, for a block that uses them without showing where they
 * come from. `upload` is the server's builder or the client, whichever the
 * block uses it as.
 */
const AMBIENT: Array<
  [name: RegExp, declaration: string | ((code: string) => string)]
> = [
  [
    /\bcreateUploadConfig\b/,
    'import { createUploadConfig } from "pushduck/server";',
  ],
  [
    /\bcreateUploadClient\b/,
    'import { createUploadClient } from "pushduck/client";',
  ],
  [/\bUploadError\b/, 'import { UploadError } from "pushduck/server";'],
  [/\buseUploadRoute\b/, 'import { useUploadRoute } from "pushduck/client";'],
  [
    /(?<![\w.'"`/-])upload(?=\s*\.)/,
    (code) =>
      /\bupload\s*\.(image|file|object|createRouter)\(/.test(code)
        ? 'declare const upload: import("pushduck/server").UploadInitResult["upload"];'
        : 'declare const upload: Record<string, (options?: import("pushduck/core").UploadClientConfig) => import("pushduck/client").S3RouteUploadResult>;',
  ],
  [
    /(?<![\w.'"`/-])storage(?=\s*\.)/,
    'declare const storage: import("pushduck/server").UploadInitResult["storage"];',
  ],
];

/** What to append so the block's use of pushduck is typed, or "" for none. */
function preamble(code: string): string {
  return AMBIENT.filter(([name]) => {
    const used = name.exec(code)?.[0];
    if (!used) return false;
    const declared = new RegExp(
      `(?:import[^;]*?|const|let|var|function|\\(|,)\\s*\\{?[^;=()]*\\b${used}\\b[^;=()]*(?:\\}|=|:|\\)|from)`,
    );
    return !declared.test(code);
  })
    .map(([, declaration]) =>
      typeof declaration === "string" ? declaration : declaration(code),
    )
    .join(" ");
}

const problems: string[] = [];
for (const pattern of ENV_SOURCES) {
  for await (const file of new Glob(pattern).scan(ROOT)) {
    const text = await Bun.file(join(ROOT, file)).text();
    for (const [wrong, right] of ENV_NAMES) {
      for (const match of text.matchAll(wrong)) {
        const line = text
          .slice(0, match.index + match[0].length)
          .split("\n").length;
        const name = /\w+$/.exec(match[0])?.[0];
        problems.push(`${file}:${line}  ${name}: use ${right}`);
      }
    }
  }
}

const blocks = new Map<string, Block>();
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

for (const pattern of SOURCES) {
  for await (const file of new Glob(pattern).scan(ROOT)) {
    const text = await Bun.file(join(ROOT, file)).text();
    const fence =
      /^([ \t]*)```(typescript|ts|tsx)\b[^\n]*\n([\s\S]*?)^[ \t]*```/gm;
    for (const match of text.matchAll(fence)) {
      const code = match[3];
      const ambient = preamble(code);
      if (!ambient && !code.includes("pushduck")) continue;
      const extension = dialect(code);
      if (!extension) {
        skipped++;
        continue;
      }
      const line = text.slice(0, match.index).split("\n").length;
      const name = `${file.replace(/[^\w]+/g, "_")}_${line}.${extension}`;
      blocks.set(name, { file, line });
      await Bun.write(join(OUT, name), `${code}\n${ambient}\nexport {};\n`);
    }
  }
}

if (blocks.size < 50) {
  console.error(
    `Only ${blocks.size} blocks extracted; the pattern must be broken.`,
  );
  process.exit(1);
}

const source = "../src";
await Bun.write(
  join(OUT, "tsconfig.json"),
  JSON.stringify({
    extends: "../../../tsconfig.base.json",
    compilerOptions: {
      jsx: "react-jsx",
      types: ["node", "bun"],
      paths: {
        "pushduck/server": [`${source}/server.ts`],
        "pushduck/client": [`${source}/client.ts`],
        "pushduck/adapters": [`${source}/adapters/index.ts`],
        "pushduck/adapters/*": [`${source}/adapters/*.ts`],
        "pushduck/*": [`${source}/*.ts`],
        pushduck: [`${source}/index.ts`],
      },
    },
    include: ["*.ts", "*.tsx"],
  }),
);

const check = Bun.spawnSync(
  ["bun", "check", "--no-script", "--no-pretty", "--all", "-p", OUT],
  { cwd: ROOT },
);
const output = check.stdout.toString() + check.stderr.toString();

let checked = false;
for (const line of output.split("\n")) {
  if (/checked \d+ files|No type errors/.test(line)) checked = true;
  const match = /([^/\s]+\.tsx?)\((\d+),\d+\): error TS(\d+): (.*)$/.exec(line);
  const block = match && blocks.get(match[1]);
  if (!match || !block) continue;
  const code = Number(match[3]);
  if (OTHER_LIBRARIES.test(match[4])) continue;
  // A missing module is only the page's business when it is ours.
  const ours = code === 2307 && /'pushduck[/']/.test(match[4]);
  if (FRAGMENT.has(code) && !ours) continue;
  problems.push(
    `${block.file}:${block.line + Number(match[2])}  TS${code} ${match[4]}`,
  );
}
if (!checked) {
  console.error(output);
  console.error("bun check did not finish; see above.");
  process.exit(1);
}

if (!process.argv.includes("--keep"))
  await rm(OUT, { recursive: true, force: true });

for (const problem of problems) console.error(problem);
console.log(
  `${blocks.size} blocks checked, ${skipped} partial ones skipped, ${problems.length} problems`,
);
process.exit(problems.length > 0 ? 1 : 0);
