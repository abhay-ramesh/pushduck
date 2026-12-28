import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Prerendered at build: the skill is read once, from the repository.
export const revalidate = false;

/**
 * The pushduck agent skill, so a coding agent can be pointed at one URL:
 * "follow https://pushduck.org/skill.md". The source of truth is
 * skills/pushduck/SKILL.md at the repository root, which is also what
 * `npx skills add abhay-ramesh/pushduck` installs.
 */
export async function GET() {
  const skill = await readFile(
    join(process.cwd(), "..", "skills", "pushduck", "SKILL.md"),
    "utf8",
  );

  return new Response(skill, {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}
