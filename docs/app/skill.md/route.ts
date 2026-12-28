import { readSkill } from "@/lib/skill";

// Prerendered at build: the skill is read once, from the repository.
export const revalidate = false;

/** The setup skill, so an agent can be pointed at one address. */
export async function GET() {
  return new Response(await readSkill(), {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}
