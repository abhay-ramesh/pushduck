import { LLMCopyButton, ViewOptions } from "@/components/page-actions";
import { markdownPath } from "@/lib/get-llm-text";
import { baseUrl } from "@/lib/metadata";
import { source } from "@/lib/source";
import { getMDXComponents } from "@/mdx-components";
import { createRelativeLink } from "fumadocs-ui/mdx";
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
} from "fumadocs-ui/layouts/docs/page";
import { notFound } from "next/navigation";

export default async function Page(props: {
  params: Promise<{ slug?: string[] }>;
}) {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const { body: MDXContent, toc } = await page.data.load();

  return (
    <DocsPage
      tableOfContent={{
        style: "clerk",
      }}
      toc={toc}
      full={page.data.full}
      className="max-w-[800px]"
    >
      <header className="mb-4 flex flex-col gap-x-6 gap-y-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <DocsTitle className="text-4xl font-extrabold tracking-tight">
            {page.data.title}
          </DocsTitle>
          <DocsDescription className="mt-3 mb-0 text-lg text-pretty">
            {page.data.description}
          </DocsDescription>
        </div>
        <div className="flex shrink-0 gap-2 sm:pt-1.5">
          <LLMCopyButton markdownUrl={markdownPath(page.url)} />
          <ViewOptions
            markdownUrl={markdownPath(page.url)}
            githubUrl={`https://github.com/abhay-ramesh/pushduck/blob/main/docs/content/docs/${page.path}`}
          />
        </div>
      </header>
      <DocsBody>
        <MDXContent
          components={getMDXComponents({
            // this allows you to link to other pages with relative file paths
            a: createRelativeLink(source, page),
          })}
        />
      </DocsBody>
    </DocsPage>
  );
}

export async function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata(props: {
  params: Promise<{ slug?: string[] }>;
}) {
  const params = await props.params;
  const { slug = [] } = params;
  const page = source.getPage(slug);
  if (!page) notFound();

  const image = ["/docs-og", ...slug, "image.png"].join("/");
  const imageUrl = `${baseUrl.origin}${image}`;

  return {
    title: page.data.title,
    description: page.data.description,
    alternates: {
      canonical: page.url,
      types: { "text/markdown": markdownPath(page.url) },
    },
    openGraph: {
      title: page.data.title,
      description: page.data.description,
      type: "article",
      url: `${baseUrl.origin}/docs/${slug.join("/")}`,
      images: {
        url: imageUrl,
        width: 1200,
        height: 630,
        alt: page.data.title,
      },
    },
    twitter: {
      card: "summary_large_image",
      title: page.data.title,
      description: page.data.description,
      images: imageUrl,
    },
  };
}
