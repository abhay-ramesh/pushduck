import { AGENT_NOTE, getLLMText } from "@/lib/get-llm-text";
import { source } from "@/lib/source";

export const revalidate = false;

const headers = { "Content-Type": "text/markdown; charset=utf-8" };

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug?: string[] }> },
) {
  const { slug } = await params;
  const page = source.getPage(slug);
  if (!page) {
    // An empty 404 leaves an agent guessing at more addresses.
    return new Response(`# Page not found\n\n${AGENT_NOTE}\n`, {
      status: 404,
      headers,
    });
  }

  return new Response(`${AGENT_NOTE}\n\n${await getLLMText(page)}`, {
    headers,
  });
}

export function generateStaticParams() {
  return source.generateParams();
}
