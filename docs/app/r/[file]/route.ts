import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * The component registry, built by packages/ui into public/r and served as
 * /r/<component>.json for `npx shadcn add` and `npx @pushduck/cli@latest add`.
 * Prerendered at build; any other name is a 404.
 */
export const dynamic = "force-static";
export const dynamicParams = false;

const REGISTRY = join(process.cwd(), "..", "packages", "ui", "public", "r");

export async function generateStaticParams() {
  return (await readdir(REGISTRY)).map((file) => ({ file }));
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> },
) {
  const { file } = await params;
  return new Response(await readFile(join(REGISTRY, file), "utf8"), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
