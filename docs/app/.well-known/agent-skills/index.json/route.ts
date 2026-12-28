import { createHash } from "node:crypto";
import { readSkill } from "@/lib/skill";

export const revalidate = false;

/**
 * Where agents and `npx skills add https://pushduck.org` look for a site's
 * skills: https://github.com/cloudflare/agent-skills-discovery-rfc.
 */
export async function GET() {
  const skill = await readSkill();
  const field = (name: string) =>
    new RegExp(`^${name}: (.+)$`, "m").exec(skill)?.[1];

  return Response.json({
    $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
    skills: [
      {
        name: field("name"),
        type: "skill-md",
        description: field("description"),
        url: "/skill.md",
        digest: `sha256:${createHash("sha256").update(skill).digest("hex")}`,
      },
    ],
  });
}
