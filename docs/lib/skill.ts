import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * The setup skill. Its source is skills/pushduck/SKILL.md at the repository
 * root, which is also what `npx skills add abhay-ramesh/pushduck` installs and
 * what the npm package ships.
 */
export function readSkill(): Promise<string> {
  return readFile(
    join(process.cwd(), "..", "skills", "pushduck", "SKILL.md"),
    "utf8",
  );
}
