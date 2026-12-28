/**
 * @fileoverview Turns a docs page (MDX) into Markdown a coding agent can read.
 *
 * Pages use components: callouts, tabs, cards, type tables. On the website
 * they render; as text, `<Card title="…" href="…" />` and a page of
 * `<TypeTable type={{ … }}>` are noise around what the page says. Each
 * component has its Markdown equivalent here, and one without an equivalent
 * is an error, so a new component can't quietly disappear from what agents
 * read.
 *
 * Used for the Markdown pages on pushduck.org and for the docs shipped in the
 * npm package, so both say the same.
 */

import { remark } from "remark";
import remarkGfm from "remark-gfm";
import remarkMdx from "remark-mdx";

/** Just enough of mdast and its MDX extension. */
interface Node {
  type: string;
  children?: Node[];
  value?: string;
  url?: string;
  name?: string | null;
  attributes?: Array<{
    type: string;
    name?: string;
    value?: string | null | Parsed;
  }>;
  [key: string]: unknown;
}

const processor = remark()
  .use(remarkMdx)
  .use(remarkGfm)
  .data("settings", { bullet: "-", emphasis: "_", rule: "-" });

export interface PlainMarkdownOptions {
  /** Rewrites a link's address. Addresses are left as they are by default. */
  link?: (url: string) => string;
}

export interface PlainPage {
  title: string;
  description?: string;
  /** The page as Markdown, starting with its title. */
  markdown: string;
}

export function plainMarkdown(
  mdx: string,
  options: PlainMarkdownOptions = {},
): PlainPage {
  const { data, body } = splitFrontmatter(mdx);
  const tree = processor.parse(body) as unknown as Node;
  tree.children = convertAll(tree.children ?? [], options);
  const markdown = processor.stringify(tree as never);

  return {
    ...data,
    markdown: [
      `# ${data.title}`,
      ...(data.description ? [data.description] : []),
      markdown.trim(),
    ]
      .join("\n\n")
      .concat("\n"),
  };
}

function splitFrontmatter(mdx: string) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(mdx);
  const field = (name: string) =>
    new RegExp(`^${name}:\\s*(.*)$`, "m")
      .exec(match?.[1] ?? "")?.[1]
      .trim()
      .replace(/^(["'])(.*)\1$/, "$2");
  return {
    data: {
      title: field("title") ?? "Untitled",
      description: field("description") || undefined,
    },
    body: match ? mdx.slice(match[0].length) : mdx,
  };
}

// ========================================
// Components
// ========================================

const text = (value: string): Node => ({ type: "text", value });
const paragraph = (...children: Node[]): Node => ({
  type: "paragraph",
  children,
});
const strong = (value: string): Node => ({
  type: "strong",
  children: [text(value)],
});
const code = (value: string): Node => ({ type: "inlineCode", value });
const list = (items: Node[][]): Node => ({
  type: "list",
  spread: false,
  children: items.map((children) => ({
    type: "listItem",
    spread: false,
    children,
  })),
});

const CALLOUTS: Record<string, string> = {
  warn: "Warning",
  warning: "Warning",
  error: "Important",
  tip: "Tip",
};

type Component = (
  props: Record<string, unknown>,
  children: Node[],
  options: PlainMarkdownOptions,
) => Node[];

const unwrap: Component = (_, children) => children;
const titled =
  (prop: string): Component =>
  (props, children) => [paragraph(strong(String(props[prop]))), ...children];

const COMPONENTS: Record<string, Component> = {
  Accordions: unwrap,
  Accordion: titled("title"),
  Tabs: unwrap,
  Tab: titled("value"),
  Steps: unwrap,
  Step: unwrap,
  Cards: unwrap,
  Card: ({ title, description, href }, children, options) => {
    const label = String(title);
    const url = typeof href === "string" ? href : undefined;
    const head = url
      ? {
          type: "link",
          url: options.link?.(url) ?? url,
          children: [text(label)],
        }
      : strong(label);
    return [
      list([
        [
          paragraph(
            head,
            ...(description ? [text(`: ${String(description)}`)] : []),
          ),
          ...children,
        ],
      ]),
    ];
  },
  Callout: ({ type, title }, children) => [
    {
      type: "blockquote",
      children: [
        paragraph(
          strong(
            [CALLOUTS[String(type)] ?? "Note", title]
              .filter(Boolean)
              .join(": "),
          ),
        ),
        ...children,
      ],
    },
  ],
  Files: unwrap,
  Folder: ({ name }, children) => [
    list([[paragraph(code(`${String(name)}/`)), ...children]]),
  ],
  File: ({ name }) => [list([[paragraph(code(String(name)))]])],
  TypeTable: ({ type }) => [
    list(
      Object.entries(
        type as Record<
          string,
          {
            type?: string;
            description?: unknown;
            default?: unknown;
            required?: boolean;
          }
        >,
      ).map(([name, field]) => [
        paragraph(
          code(name),
          ...(field.type ? [text(" "), code(field.type)] : []),
          ...(field.required ? [text(", required")] : []),
          ...(field.default !== undefined
            ? [text(", default "), code(String(field.default))]
            : []),
          ...(field.description
            ? [text(`: ${String(field.description)}`)]
            : []),
        ),
      ]),
    ),
  ],
  Mermaid: ({ chart }) => [
    { type: "code", lang: "mermaid", value: String(chart).trim() },
  ],
  SetupPrompt: () => [
    paragraph(
      text("To set pushduck up with a coding agent, have it follow "),
      {
        type: "link",
        url: "https://pushduck.org/skill.md",
        children: [text("https://pushduck.org/skill.md")],
      },
      text("."),
    ),
  ],
  // A live widget: nothing to read.
  UploadDemo: () => [],
  // The name follows it.
  Logo: () => [],
};

// ========================================
// Walking the page
// ========================================

function convertAll(nodes: Node[], options: PlainMarkdownOptions): Node[] {
  return joinLists(nodes.flatMap((node) => convert(node, options)));
}

function convert(node: Node, options: PlainMarkdownOptions): Node[] {
  switch (node.type) {
    case "mdxjsEsm": // import … from
    case "mdxFlowExpression": // {/* a comment */}
      return [];
    case "mdxTextExpression":
      return /^\s*\/\*/.test(node.value ?? "") ? [] : [text(literal(node))];
    case "mdxJsxFlowElement":
    case "mdxJsxTextElement":
      return convertElement(node, options);
  }

  const next: Node = { ...node };
  if (node.children) next.children = convertAll(node.children, options);
  if ((node.type === "link" || node.type === "definition") && node.url) {
    next.url = options.link?.(node.url) ?? node.url;
  }
  return [next];
}

/** `{"text"}` in a sentence, used where MDX would read the text as syntax. */
function literal(node: Node): string {
  return String(evaluate(node as unknown as Parsed));
}

function convertElement(node: Node, options: PlainMarkdownOptions): Node[] {
  const children = convertAll(node.children ?? [], options);
  const name = node.name;
  // A fragment, or a plain HTML wrapper such as a <div> around cards.
  if (!name || /^[a-z]/.test(name)) return children;

  const component = COMPONENTS[name];
  if (!component) {
    throw new Error(
      `<${name}> has no Markdown equivalent. Add one to docs/lib/plain-markdown.ts.`,
    );
  }
  return component(props(node), children, options);
}

function props(node: Node): Record<string, unknown> {
  return Object.fromEntries(
    (node.attributes ?? []).flatMap(({ name, value }) => {
      // `icon` is only ever an element, and only ever decoration.
      if (!name || name === "icon") return [];
      if (value === null || value === undefined) return [[name, true]];
      return [[name, typeof value === "string" ? value : evaluate(value)]];
    }),
  );
}

/** The parts of an ESTree expression a page's props are written in. */
type Expression =
  | { type: "Literal"; value: unknown }
  | {
      type: "TemplateLiteral";
      quasis: Array<{ value: { cooked: string } }>;
      expressions: unknown[];
    }
  | { type: "ArrayExpression"; elements: Expression[] }
  | {
      type: "ObjectExpression";
      properties: Array<{
        key: { name?: string; value?: string };
        value: Expression;
      }>;
    };

/** What a remark-mdx expression carries once parsed. */
interface Parsed {
  value: string;
  data?: { estree?: { body: Array<{ expression?: Expression }> } | null };
}

/** The value of a literal: a string, an object, an array, a template. */
function evaluate(parsed: Parsed): unknown {
  const read = (expression: Expression | undefined): unknown => {
    switch (expression?.type) {
      case "Literal":
        return expression.value;
      case "TemplateLiteral":
        if (expression.expressions.length > 0) break;
        return expression.quasis.map(({ value }) => value.cooked).join("");
      case "ArrayExpression":
        return expression.elements.map(read);
      case "ObjectExpression":
        return Object.fromEntries(
          expression.properties.map(({ key, value }) => [
            key.name ?? key.value,
            read(value),
          ]),
        );
    }
    throw new Error(`Not a literal, so it has no text: {${parsed.value}}`);
  };
  return read(parsed.data?.estree?.body[0]?.expression);
}

/** Cards and files in a row are one list, not a list each. */
function joinLists(nodes: Node[]): Node[] {
  const joined: Node[] = [];
  for (const node of nodes) {
    const previous = joined.at(-1);
    if (
      node.type === "list" &&
      previous?.type === "list" &&
      !node.position &&
      !previous.position
    ) {
      previous.children = [...previous.children!, ...node.children!];
    } else {
      joined.push(node);
    }
  }
  return joined;
}
