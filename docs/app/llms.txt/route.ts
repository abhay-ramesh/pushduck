import { markdownPath } from "@/lib/get-llm-text";
import { llmsIndex } from "@/lib/llms-index";
import { baseUrl } from "@/lib/metadata";
import { source } from "@/lib/source";

export const revalidate = false;

/** The docs index; every page in one file is at /llms-full.txt. */
export async function GET() {
  const url = (path: string) => new URL(path, baseUrl).toString();
  const index = llmsIndex(
    source.getPages().map(({ slugs, url: path, data }) => ({
      slugs,
      path,
      title: data.title,
      description: data.description,
    })),
    ({ path }) => url(markdownPath(path)),
  );

  const body = `# Pushduck

> Direct-to-storage file uploads for any web app. The server signs; the browser uploads straight to S3, Cloudflare R2, Google Cloud Storage, MinIO, DigitalOcean Spaces or any S3-compatible store, so file bytes never pass through your server. TypeScript (React, Vue, Svelte, Solid, React Native), with Go and Python servers.

Install with \`npm install pushduck\`. The server defines upload routes with a schema builder; the client calls one hook per route. Every page below is markdown.

**Setting pushduck up in a project?** Follow the skill at ${url("/skill.md")}: it covers inspecting the project, the route, provider config, client, bucket CORS and verification, in order.

**Already using pushduck?** The docs for the installed version are in the package: start at \`node_modules/pushduck/dist/docs/llms.txt\`.

${index}

## Optional

- [Setup skill](${url("/skill.md")}): step-by-step setup for coding agents; also \`npx skills add abhay-ramesh/pushduck\`.
- [Full documentation](${url("/llms-full.txt")}): every page above in a single file.
`;

  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
