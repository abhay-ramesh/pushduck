import { Mermaid } from "@/components/mdx/mermaid";
import { SetupPrompt } from "@/components/setup-prompt";
import { UploadManifest } from "@/components/home/upload-manifest";
import { Logo } from "@/lib/logos";
import * as Accordion from "fumadocs-ui/components/accordion";
import { Callout } from "fumadocs-ui/components/callout";
import { Cards } from "fumadocs-ui/components/card";
import Link from "next/link";
import * as Steps from "fumadocs-ui/components/steps";
import * as Tabs from "fumadocs-ui/components/tabs";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import type { ComponentProps, ReactNode } from "react";

/** Tinted rather than boxed: code is the one thing on a page with a frame. */
function Note(props: ComponentProps<typeof Callout>) {
  return (
    <Callout
      {...props}
      className="gap-3 rounded-lg border-0 bg-(--callout-color)/10 p-4 text-[0.9375rem]/6 [&>[role=none]]:hidden"
    />
  );
}

function Card({
  title,
  description,
  href,
  icon,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  href?: string;
  icon?: ReactNode;
  children?: ReactNode;
}) {
  const className =
    "not-prose block rounded-xl border px-4 py-3.5 text-[0.9375rem]/6";
  const content = (
    <>
      <span className="flex items-center gap-2 font-semibold">
        {icon}
        {title}
      </span>
      {(description || children) && (
        <span className="mt-0.5 block text-fd-muted-foreground [&_p]:my-0">
          {description}
          {children}
        </span>
      )}
    </>
  );

  return href ? (
    <Link
      href={href}
      className={`${className} transition-colors hover:border-fd-primary hover:bg-fd-card`}
    >
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  );
}

function UploadDemo() {
  // A widget, which the Markdown page leaves out on purpose.
  return (
    <div className="not-prose my-6" data-markdown-ignore>
      <UploadManifest />
    </div>
  );
}

// use this function to get MDX components, you will need it for rendering MDX
export function getMDXComponents(components?: MDXComponents): MDXComponents {
  return {
    ...defaultMdxComponents,
    UploadDemo,
    Logo: ({ name }: { name: string }) => (
      <Logo name={name} className="my-0! me-1.5 inline size-4 align-[-3px]" />
    ),
    Mermaid,
    SetupPrompt,
    ...Steps,
    Callout: Note,
    ...Tabs,
    Cards,
    Card,
    ...Accordion,
    ...components,
  };
}
