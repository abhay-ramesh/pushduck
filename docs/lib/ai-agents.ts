/**
 * Who is reading the docs without a browser.
 *
 * AI crawlers, assistants and coding agents fetch pages server-side and never
 * run JavaScript, so the client-side analytics cannot see them at all. The
 * proxy classifies them from the User-Agent instead.
 */

export type AgentKind =
  /** Bulk crawling for model training or a search index. */
  | "crawler"
  /** Fetching a page because a person asked an assistant something. */
  | "assistant"
  /** A coding agent or IDE reading docs while it writes code. */
  | "coding-agent"
  /** An HTTP library: a script, an agent framework, or a tool without its own UA. */
  | "script"
  | "unknown";

export interface Agent {
  name: string;
  kind: AgentKind;
}

/** Checked in order; the first match wins, so specific names precede generic ones. */
const AGENTS: Array<[RegExp, Agent]> = [
  // Coding agents. Claude Code's WebFetch identifies as Claude-User with a
  // claude-code product token, so it must precede the plain Claude-User rule.
  [/claude-code/i, { name: "Claude Code", kind: "coding-agent" }],
  [/cursor/i, { name: "Cursor", kind: "coding-agent" }],
  [/codex/i, { name: "Codex", kind: "coding-agent" }],
  [/windsurf|codeium/i, { name: "Windsurf", kind: "coding-agent" }],
  [/copilot/i, { name: "GitHub Copilot", kind: "coding-agent" }],
  [/\bcline\b/i, { name: "Cline", kind: "coding-agent" }],
  [/aider/i, { name: "Aider", kind: "coding-agent" }],
  [/v0bot|vercel-v0/i, { name: "v0", kind: "coding-agent" }],
  [/bolt|stackblitz/i, { name: "Bolt", kind: "coding-agent" }],
  [/lovable/i, { name: "Lovable", kind: "coding-agent" }],

  // Assistants fetching on a person's behalf.
  [/ChatGPT-User/i, { name: "ChatGPT", kind: "assistant" }],
  [/Claude-User/i, { name: "Claude", kind: "assistant" }],
  [/Perplexity-User/i, { name: "Perplexity", kind: "assistant" }],
  [/MistralAI-User/i, { name: "Mistral", kind: "assistant" }],
  [/DuckAssistBot/i, { name: "DuckDuckGo Assist", kind: "assistant" }],
  [/Gemini|Google-Agent/i, { name: "Gemini", kind: "assistant" }],

  // Crawlers for training data and AI search.
  [/GPTBot/i, { name: "GPTBot", kind: "crawler" }],
  [/OAI-SearchBot/i, { name: "OpenAI Search", kind: "crawler" }],
  [/ClaudeBot|anthropic-ai/i, { name: "ClaudeBot", kind: "crawler" }],
  [/Claude-SearchBot/i, { name: "Claude Search", kind: "crawler" }],
  [/PerplexityBot/i, { name: "PerplexityBot", kind: "crawler" }],
  [/Google-Extended|GoogleOther/i, { name: "Google AI", kind: "crawler" }],
  [/Applebot/i, { name: "Applebot", kind: "crawler" }],
  [/Amazonbot/i, { name: "Amazonbot", kind: "crawler" }],
  [/meta-externalagent|FacebookBot/i, { name: "Meta AI", kind: "crawler" }],
  [/Bytespider/i, { name: "Bytespider", kind: "crawler" }],
  [/CCBot/i, { name: "Common Crawl", kind: "crawler" }],
  [/cohere-ai/i, { name: "Cohere", kind: "crawler" }],
  [/YouBot/i, { name: "You.com", kind: "crawler" }],

  // Generic HTTP clients.
  [/^curl\//i, { name: "curl", kind: "script" }],
  [
    /python-requests|python-httpx|aiohttp|python-urllib/i,
    { name: "Python", kind: "script" },
  ],
  [/node-fetch|undici|axios|got\b|\bnode\b/i, { name: "Node", kind: "script" }],
  [/Go-http-client/i, { name: "Go", kind: "script" }],
  [/^Wget/i, { name: "wget", kind: "script" }],
];

/** The AI agent behind a User-Agent, or null for an ordinary browser. */
export function classifyAgent(userAgent: string | null): Agent | null {
  if (!userAgent) return { name: "none", kind: "unknown" };
  for (const [pattern, agent] of AGENTS) {
    if (pattern.test(userAgent)) return agent;
  }
  return null;
}
