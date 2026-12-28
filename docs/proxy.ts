import { isMarkdownPreferred } from "fumadocs-core/negotiation";
import {
  type NextFetchEvent,
  type NextRequest,
  NextResponse,
} from "next/server";
import { classifyAgent } from "./lib/ai-agents";

/** Paths whose only audience is software: an LLM, an agent, or a script. */
const MACHINE_PATHS = new Set([
  "/llms.txt",
  "/llms-full.txt",
  "/skill.md",
  "/.well-known/agent-skills/index.json",
]);

export function proxy(request: NextRequest, event: NextFetchEvent) {
  const { pathname } = request.nextUrl;
  const machine = MACHINE_PATHS.has(pathname);

  // A docs page is served as Markdown to whoever asks for it, with `.md` (or
  // `.mdx`, the older address) or with an `Accept` header. Agents send both.
  const page = machine ? pathname : pathname.replace(/\.mdx?$/, "");
  const markdown =
    !machine && (page !== pathname || isMarkdownPreferred(request));

  recordAgentFetch(request, event, {
    format: machine ? pathname.slice(1) : markdown ? "markdown" : "html",
  });

  if (machine) return NextResponse.next();

  const response = markdown
    ? NextResponse.rewrite(
        new URL(
          page.replace(/^\/docs(\/index$)?/, "/llms.mdx"),
          request.nextUrl,
        ),
      )
    : NextResponse.next();
  // One address, two formats: a cache must keep them apart.
  response.headers.append("Vary", "Accept");
  return response;
}

/**
 * Sends a `docs_fetched_by_agent` event for reads the browser analytics can
 * never see.
 *
 * Machine-readable formats are recorded whatever the client, since a person
 * in a browser does not ask for them. HTML is recorded only for a recognised
 * AI agent, so ordinary visitors are left to the client-side snippet and are
 * not counted twice.
 *
 * The capture runs in `waitUntil`, after the response is on its way, and its
 * failure is swallowed: analytics must never slow or break a page.
 */
function recordAgentFetch(
  request: NextRequest,
  event: NextFetchEvent,
  { format }: { format: string },
) {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return;

  const userAgent = request.headers.get("user-agent");
  const agent = classifyAgent(userAgent);
  if (format === "html" && !agent) return;

  const host =
    process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com";
  // A browser asking for markdown is usually the docs' own "Copy Markdown"
  // button, so name it rather than lumping it in with unknown clients.
  const name =
    agent?.name ??
    (/Mozilla\//.test(userAgent ?? "") ? "Browser" : "unrecognised");

  event.waitUntil(
    fetch(`${host}/capture/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: key,
        event: "docs_fetched_by_agent",
        distinct_id: `agent:${name}`,
        properties: {
          agent: name,
          agent_kind: agent?.kind ?? "unknown",
          format,
          path: request.nextUrl.pathname,
          user_agent: userAgent,
          referrer: request.headers.get("referer"),
          $current_url: request.nextUrl.href,
          // One synthetic distinct_id per agent: no person profiles, and no
          // GeoIP, which would only locate Vercel's edge.
          $process_person_profile: false,
          $geoip_disable: true,
        },
      }),
    }).catch(() => undefined),
  );
}

export const config = {
  matcher: [
    "/docs/:path*",
    "/docs.md",
    "/docs.mdx",
    "/llms.txt",
    "/llms-full.txt",
    "/skill.md",
    "/.well-known/agent-skills/index.json",
  ],
};
