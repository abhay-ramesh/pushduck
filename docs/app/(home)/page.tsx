import { CopyCommand } from "@/components/home/copy-command";
import { UploadManifest } from "@/components/home/upload-manifest";
import { source } from "@/lib/source";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { codeToHtml } from "shiki";

const SERVER = `import { createUploadConfig } from "pushduck/server";

const { upload } = createUploadConfig()
  .provider("aws", () => ({
    bucket: process.env.S3_BUCKET,
    region: process.env.AWS_REGION,
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  }))
  .build();

const router = upload.createRouter({
  avatar: upload
    .image()
    .maxSize("5MB")
    .middleware(async ({ req }) => {
      const user = await requireUser(req);
      return { userId: user.id };
    })
    .onComplete(({ storagePath, metadata }) =>
      saveAvatar(metadata.userId, storagePath),
    ),
});

export const { GET, POST } = router.handlers;
export type AppRouter = typeof router;`;

const CLIENT = `"use client";
import { useUpload } from "pushduck/client";
import type { AppRouter } from "./api/upload/route";

export function AvatarInput() {
  const { uploadFiles, files } = useUpload<AppRouter>(
    "avatar",
    { endpoint: "/api/upload" },
  );

  return (
    <>
      <input
        type="file"
        accept="image/*"
        onChange={(event) =>
          uploadFiles([...(event.target.files ?? [])])
        }
      />
      {files.map((file) => (
        <p key={file.id}>
          {file.name}: {file.error ?? \`\${file.progress}%\`}
        </p>
      ))}
    </>
  );
}`;

const HANDLED = [
  [
    "Limits that hold",
    "Size and type are checked before signing, and again on the stored object.",
  ],
  [
    "Progress",
    "Percent, speed and time left, for each file and for the batch.",
  ],
  [
    "Large files",
    "Split into parts above 100 MB, sent in parallel, each retried by itself.",
  ],
  [
    "Safe object keys",
    "Every path is sanitised, and one that escapes its folder is refused.",
  ],
  [
    "Errors you can branch on",
    "One set of typed codes, the same on the server and in the browser.",
  ],
  ["Files afterwards", "List, read, copy, sign and delete what you stored."],
];

const LEFT_TO_YOU: { title: string; text: string; href?: string }[] = [
  {
    title: "Who may upload",
    text: "Call your auth library in middleware.",
    href: "/docs/guides/security/authentication",
  },
  {
    title: "Saving the record",
    text: "Write to your database in onComplete.",
    href: "/docs/recipes/database-record",
  },
  {
    title: "Resizing images",
    text: "Run Sharp or an image CDN on the stored file.",
    href: "/docs/recipes/image-thumbnails",
  },
  {
    title: "Scanning for viruses",
    text: "Hand the stored file to a scanner.",
    href: "/docs/recipes/virus-scanning",
  },
  {
    title: "Quotas and rate limits",
    text: "Count in middleware, with your own store.",
    href: "/docs/recipes/rate-limiting",
  },
];

/** Link names for a docs section, in its sidebar order. */
const SERVERS = [
  "nextjs",
  "remix",
  "sveltekit",
  "nuxtjs",
  "tanstack-start",
  "solidjs-start",
  "qwik",
  "astro",
  "fresh",
  "hono",
  "elysia",
  "bun",
  "nitro-h3",
  "express",
  "fastify",
];
const STORAGE = [
  "aws-s3",
  "cloudflare-r2",
  "digitalocean-spaces",
  "google-cloud",
  "minio",
  "neon-object-storage",
  "s3-compatible",
];

/** Where each client binding is documented. */
const INTERFACES = [
  { name: "React", href: "/docs/api/client/use-upload-route" },
  { name: "React Native", href: "/docs/integrations/expo" },
  { name: "Vue", href: "/docs/integrations/nuxtjs" },
  { name: "Svelte", href: "/docs/integrations/sveltekit" },
  { name: "Solid", href: "/docs/integrations/solidjs-start" },
  { name: "Plain JavaScript", href: "/docs/integrations" },
];

function pageLinks(section: string, slugs: string[]) {
  return slugs.map((slug) => {
    const page = source.getPage([section, slug]);
    if (!page) throw new Error(`No docs page at ${section}/${slug}`);
    return { name: page.data.title, href: page.url };
  });
}

export default function HomePage() {
  return (
    <main className="flex-1">
      <section className="bg-field text-on-field">
        <div className="mx-auto grid max-w-6xl items-end gap-x-8 px-6 pt-14 md:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] md:pt-20">
          <div className="pb-14 md:pb-44">
            <h1 className="max-w-[12ch] font-display text-5xl leading-[0.98] font-extrabold tracking-tight sm:text-7xl">
              File uploads that skip your server
            </h1>
            <p className="mt-6 max-w-[46ch] text-lg leading-relaxed">
              Declare a route and call a hook. Files go from the browser
              straight to your own S3-compatible bucket, typed from one end to
              the other.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/docs/quick-start"
                className="inline-flex h-12 items-center rounded-xl bg-on-field px-6 font-semibold text-field transition-opacity hover:opacity-85"
              >
                Get started
              </Link>
              <CopyCommand command="npm install pushduck" />
            </div>
          </div>
          <Image
            src="/pushduck-mascot.png"
            alt=""
            width={440}
            height={440}
            priority
            className="mx-auto -mt-6 w-56 md:mb-[5.6rem] md:w-full"
          />
        </div>
      </section>

      <section className="mx-auto -mt-3 max-w-6xl px-6 md:-mt-28">
        <UploadManifest />
      </section>

      <Section
        title="Two files, and you're uploading"
        text="The route decides what is allowed. The hook knows its name, because it imports the router's type."
      >
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <CodeFile path="app/api/upload/route.ts" code={SERVER} lang="ts" />
          <CodeFile path="app/avatar-input.tsx" code={CLIENT} lang="tsx" />
        </div>
      </Section>

      <Section
        title="What it does, and what it leaves to you"
        text="Pushduck moves files and checks them on the way. It doesn't host, resize or scan them, so each of those stays your choice."
      >
        <div className="grid gap-x-16 gap-y-12 md:grid-cols-2">
          <div>
            <h3 className="text-xl font-semibold">Handled</h3>
            <dl className="mt-4 divide-y divide-fd-border border-y border-fd-border">
              {HANDLED.map(([title, text]) => (
                <div key={title} className="py-3.5">
                  <dt className="font-semibold">{title}</dt>
                  <dd className="text-fd-muted-foreground">{text}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <h3 className="text-xl font-semibold">Yours, with a recipe</h3>
            <ul className="mt-4 divide-y divide-fd-border border-y border-fd-border">
              {LEFT_TO_YOU.map(({ title, text, href }) => (
                <li key={title} className="py-3.5">
                  <Link
                    href={href ?? "/docs/recipes"}
                    className="font-semibold underline decoration-fd-border decoration-2 underline-offset-4 hover:decoration-fd-primary"
                  >
                    {title}
                  </Link>
                  <p className="text-fd-muted-foreground">{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Section>

      <Section
        title="Fits the stack you have"
        text="The handler takes a Request and returns a Response, so most frameworks mount it without an adapter."
      >
        <dl className="divide-y divide-fd-border border-y border-fd-border">
          <LinkRow label="Servers" links={pageLinks("integrations", SERVERS)} />
          <LinkRow label="Interfaces" links={INTERFACES} />
          <LinkRow label="Storage" links={pageLinks("providers", STORAGE)} />
        </dl>
      </Section>

      <footer className="mt-24 bg-field text-on-field">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-6 py-10">
          <p className="font-display text-2xl font-bold">
            Free, MIT licensed, and your bucket stays yours.
          </p>
          <nav className="flex flex-wrap gap-x-6 gap-y-2 font-medium">
            {[
              ["Quick start", "/docs/quick-start"],
              ["GitHub", "https://github.com/abhay-ramesh/pushduck"],
              ["Discord", "/discord"],
              ["llms.txt", "/llms.txt"],
            ].map(([name, href]) => (
              <a
                key={name}
                href={href}
                className="underline-offset-4 hover:underline"
              >
                {name}
              </a>
            ))}
          </nav>
        </div>
      </footer>
    </main>
  );
}

function Section({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <section className="mx-auto max-w-6xl px-6 pt-24">
      <h2 className="text-4xl font-bold tracking-tight">{title}</h2>
      <p className="mt-3 mb-10 max-w-[60ch] text-lg text-fd-muted-foreground">
        {text}
      </p>
      {children}
    </section>
  );
}

async function CodeFile({
  path,
  code,
  lang,
}: {
  path: string;
  code: string;
  lang: "ts" | "tsx";
}) {
  const html = await codeToHtml(code, {
    lang,
    themes: { light: "vitesse-light", dark: "vitesse-dark" },
    defaultColor: false,
  });

  return (
    <figure className="min-w-0 overflow-hidden rounded-2xl border-2 border-ink bg-fd-card dark:border-fd-border">
      <figcaption className="border-b border-fd-border px-5 py-3 font-mono text-sm text-fd-muted-foreground">
        {path}
      </figcaption>
      <div
        className="overflow-x-auto py-4 text-[13px] leading-relaxed [&_code]:block [&_code]:min-w-max [&_code]:px-5 [&_pre]:bg-transparent! [&_span]:text-(--shiki-light) dark:[&_span]:text-(--shiki-dark)"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </figure>
  );
}

function LinkRow({
  label,
  links,
}: {
  label: string;
  links: { name: string; href: string }[];
}) {
  return (
    <div className="grid gap-2 py-6 md:grid-cols-[9rem_minmax(0,1fr)]">
      <dt className="font-semibold">{label}</dt>
      <dd className="flex flex-wrap gap-x-5 gap-y-2">
        {links.map(({ name, href }) => (
          <Link
            key={name}
            href={href}
            className="text-fd-muted-foreground underline-offset-4 hover:text-fd-foreground hover:underline"
          >
            {name}
          </Link>
        ))}
      </dd>
    </div>
  );
}
