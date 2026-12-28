import { AgentSetup } from "@/components/home/agent-setup";
import { CopyCommand } from "@/components/home/copy-command";
import { UploadManifest } from "@/components/home/upload-manifest";
import { cn } from "@/lib/cn";
import { Logo } from "@/lib/logos";
import { SETUP_PROMPT } from "@/lib/setup-prompt";
import { source } from "@/lib/source";
import { ArrowRight } from "lucide-react";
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
    .paths({
      prefix: ({ metadata }) => \`users/\${metadata.userId}\`,
      name: "unique",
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

const INIT_COMMAND = "npx @pushduck/cli@latest init";

const HANDLED = [
  [
    "Limits that hold",
    "Size and type are checked before signing. Storage then refuses any other size.",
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
    "Keys the client can't choose",
    "Your server builds every path. One that escapes its folder is refused.",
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
    text: "Count files in onStart, with your own store.",
    href: "/docs/recipes/rate-limiting",
  },
];

const ALTERNATIVES = [
  {
    name: "Pushduck",
    text: "Your bucket. The checks, progress and completion are done for you.",
  },
  {
    name: "UploadThing",
    text: "Stores the files for you. Good if you don't want a bucket at all.",
  },
  {
    name: "Uppy",
    text: "A full uploader with webcam and Drive imports. Signing is up to your server.",
  },
  {
    name: "AWS SDK",
    text: "Everything S3 can do. The checks, progress and completion are yours to write.",
  },
];

interface StackLink {
  name: string;
  href: string;
  logo?: string;
}

/** Docs pages in sidebar order, each with the logo its `icon` names. */
const SERVERS = pageLinks("integrations", {
  nextjs: "nextjs",
  remix: "remix",
  sveltekit: "svelte",
  nuxtjs: "nuxtjs",
  "tanstack-start": "tanstack-start",
  "solidjs-start": "solidjs-start",
  qwik: "qwik",
  astro: "astro",
  fresh: "fresh",
  hono: "hono",
  elysia: "elysia",
  bun: "bun",
  "nitro-h3": "nitro-h3",
  express: "express",
  fastify: "fastify",
  golang: "go",
  python: "python",
});
const STORAGE = pageLinks("providers", {
  "aws-s3": "aws",
  "cloudflare-r2": "cloudflare-r2",
  "digitalocean-spaces": "digitalocean",
  "google-cloud": "gcs",
  minio: "minio",
  "neon-object-storage": "neon",
  "s3-compatible": undefined,
});
const INTERFACES: StackLink[] = [
  { name: "React", href: "/docs/api/client/use-upload-route", logo: "react" },
  { name: "React Native", href: "/docs/integrations/expo", logo: "expo" },
  { name: "Vue", href: "/docs/integrations/nuxtjs", logo: "vue" },
  { name: "Svelte", href: "/docs/integrations/sveltekit", logo: "svelte" },
  {
    name: "Solid",
    href: "/docs/integrations/solidjs-start",
    logo: "solidjs-start",
  },
  { name: "Plain JavaScript", href: "/docs/integrations", logo: "javascript" },
];

function pageLinks(
  section: string,
  logos: Record<string, string | undefined>,
): StackLink[] {
  return Object.entries(logos).map(([slug, logo]) => {
    const page = source.getPage([section, slug]);
    if (!page) throw new Error(`No docs page at ${section}/${slug}`);
    return { name: page.data.title, href: page.url, logo };
  });
}

const CARD =
  "rounded-2xl border-2 border-ink bg-fd-card dark:border-fd-foreground/30";

export default function HomePage() {
  return (
    <main className="flex-1">
      <section className="bg-field text-on-field">
        <div className="mx-auto grid max-w-6xl items-end gap-x-4 px-6 pt-14 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md:pt-20">
          <div className="pb-14 md:pb-40">
            <h1 className="font-display text-5xl leading-[0.96] font-extrabold tracking-tight sm:text-7xl lg:text-[5.5rem]">
              File uploads that skip your server
            </h1>
            <p className="mt-6 max-w-[44ch] text-lg leading-relaxed text-pretty">
              Declare a route and call a hook. Files go from the browser
              straight to your own S3-compatible bucket, and TypeScript checks
              the route names.
            </p>
            <GetStarted className="mt-8" />
            <AgentSetup>
              Free and MIT licensed. You pay only your storage provider.
            </AgentSetup>
          </div>
          <Image
            src="/pushduck-mascot.png"
            alt=""
            width={960}
            height={1086}
            sizes="(min-width: 768px) 440px, 240px"
            priority
            className="sticker relative z-10 mx-auto -mt-4 -mb-2 w-60 md:mt-0 md:mb-[4.7rem] md:w-full md:max-w-[27rem]"
          />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 md:-mt-28">
        <UploadManifest />
      </section>

      <Section
        title="Three ways to set it up"
        text="Each leaves you with a few small files that are yours to edit. Start with the first that fits."
      >
        <div className="grid gap-4 lg:grid-cols-3">
          <SetupCard
            title="Next.js"
            action={
              <CopyCommand command={INIT_COMMAND} className={SETUP_ACTION} />
            }
          >
            One command writes the route, the client and an example page. It
            checks your bucket, and offers to let your site upload to it.{" "}
            <TextLink href="/docs/api/cli">What it writes</TextLink>
          </SetupCard>
          <SetupCard
            title="Any framework, with your agent"
            action={
              <CopyCommand
                command={SETUP_PROMPT}
                label="Copy the setup prompt"
                className={SETUP_ACTION}
              />
            }
          >
            Paste it into Claude Code, Cursor, Codex or Copilot. It fits the
            framework, storage and sign-in you already have.{" "}
            <TextLink href="/docs/ai-integration">How agents read it</TextLink>
          </SetupCard>
          <SetupCard
            title="By hand"
            action={
              <CopyCommand
                command="npm install pushduck"
                className={SETUP_ACTION}
              />
            }
          >
            A route, a client and a component to paste.{" "}
            <TextLink href="/docs/quick-start">Next.js</TextLink> or{" "}
            <TextLink href="/docs/integrations">another framework</TextLink>
          </SetupCard>
        </div>
      </Section>

      <Section
        title="Two files, once your bucket is ready"
        text="The route decides what is allowed. The hook takes its name from the router's type, so a typo is a compile error."
      >
        <div className="grid gap-6 lg:grid-cols-2">
          <CodeFile
            path="app/api/upload/route.ts"
            code={SERVER}
            lang="ts"
            marks={["avatar:", "AppRouter"]}
          />
          <CodeFile
            path="app/avatar-input.tsx"
            code={CLIENT}
            lang="tsx"
            marks={['"avatar"', "AppRouter>"]}
          />
        </div>
        <p className="mt-5 max-w-[70ch] text-fd-muted-foreground">
          You also need a bucket, its keys and a CORS rule:{" "}
          <TextLink href="/docs/providers">set up a provider</TextLink>. The
          functions <code>requireUser</code> and <code>saveAvatar</code> are
          your own code.
        </p>
      </Section>

      <Section
        title="Why not one of the others?"
        text="It comes down to who holds the files and how much you want to write."
      >
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {ALTERNATIVES.map(({ name, text }, index) => (
            <li
              key={name}
              className={cn(
                "rounded-2xl border-2 p-5",
                index === 0
                  ? "border-ink bg-field text-on-field dark:border-on-field/40"
                  : "border-fd-border",
              )}
            >
              <h3 className="text-xl font-bold">{name}</h3>
              <p
                className={cn(
                  "mt-2 text-pretty",
                  index > 0 && "text-fd-muted-foreground",
                )}
              >
                {text}
              </p>
            </li>
          ))}
        </ul>
        <p className="mt-5">
          <TextLink href="/docs/comparisons">Compare them in full</TextLink>
        </p>
      </Section>

      <section className="mt-28 bg-field text-on-field">
        <div className="mx-auto max-w-6xl px-6 py-20 md:py-28">
          <h2 className="max-w-[18ch] text-4xl font-extrabold tracking-tight sm:text-6xl">
            What it does, and what it leaves to you
          </h2>
          <p className="mt-5 max-w-[56ch] text-lg">
            Pushduck moves files and checks them on the way. It doesn't host,
            resize or scan them, so each of those stays your choice.
          </p>
          <div className="mt-12 grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <div className={cn(CARD, "p-6 text-fd-foreground sm:p-8")}>
              <h3 className="text-2xl font-bold">Handled</h3>
              <dl className="mt-6 grid gap-x-10 gap-y-7 sm:grid-cols-2">
                {HANDLED.map(([title, text]) => (
                  <div key={title}>
                    <dt className="font-semibold">{title}</dt>
                    <dd className="mt-1 text-fd-muted-foreground">{text}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="rounded-2xl border-2 border-dashed border-on-field/60 p-6 sm:p-8">
              <h3 className="text-2xl font-bold">Yours, with a recipe</h3>
              <ul className="mt-4">
                {LEFT_TO_YOU.map(({ title, text, href }) => (
                  <li key={title}>
                    <Link
                      href={href ?? "/docs/recipes"}
                      className="group flex items-center justify-between gap-4 py-2.5"
                    >
                      <span>
                        <span className="block font-semibold underline-offset-4 group-hover:underline">
                          {title}
                        </span>
                        <span className="block">{text}</span>
                      </span>
                      <ArrowRight className="size-5 shrink-0 transition-transform group-hover:translate-x-1" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <p className="mt-6">
            <Link
              href="/docs/limitations"
              className="font-semibold underline decoration-2 underline-offset-4"
            >
              Read every limitation
            </Link>{" "}
            before you adopt it.
          </p>
        </div>
      </section>

      <Section
        title="Fits the stack you have"
        text="The handler takes a Request and returns a Response, so most frameworks mount it without an adapter."
      >
        <div className="grid gap-10">
          <StackRow label="Storage" links={STORAGE} />
          <StackRow label="Interfaces" links={INTERFACES} />
          <StackRow label="Servers" links={SERVERS} />
        </div>
      </Section>

      <section className="mx-auto grid max-w-6xl items-center gap-10 px-6 py-28 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
        <Image
          src="/banner.png"
          alt="The Pushduck duck wheeling boxes of files towards a truck"
          width={1536}
          height={1024}
          sizes="(min-width: 1024px) 600px, 100vw"
          className={cn(CARD, "w-full")}
        />
        <div>
          <h2 className="text-4xl font-extrabold tracking-tight sm:text-5xl">
            Send your first file
          </h2>
          <p className="mt-4 mb-8 max-w-[42ch] text-lg text-fd-muted-foreground">
            One command in a Next.js app, or the quick start for the same steps
            by hand.
          </p>
          <GetStarted />
        </div>
      </section>

      <footer className="border-t border-fd-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-6 py-8">
          <p className="text-fd-muted-foreground">
            Pushduck is MIT licensed, and your files stay in your bucket.
          </p>
          <nav className="flex flex-wrap gap-x-6 gap-y-2 font-medium">
            {[
              ["Docs", "/docs"],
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

function GetStarted({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-3", className)}>
      <Link
        href="/docs/quick-start"
        className="inline-flex h-12 items-center rounded-xl bg-ink px-6 font-semibold text-duck transition-opacity hover:opacity-85 dark:bg-[#fdf3d8] dark:text-ink"
      >
        Get started
      </Link>
      <CopyCommand command={INIT_COMMAND} />
    </div>
  );
}

/** Small enough that the longest command stays on one line. */
const SETUP_ACTION = "w-full gap-2 text-[13px]";

function SetupCard({
  title,
  action,
  children,
}: {
  title: string;
  action: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={cn(CARD, "flex flex-col gap-5 p-6")}>
      <h3 className="text-xl font-bold">{title}</h3>
      <p className="grow text-pretty text-fd-muted-foreground">{children}</p>
      {action}
    </div>
  );
}

function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="font-semibold text-fd-foreground underline decoration-fd-primary decoration-2 underline-offset-4"
    >
      {children}
    </Link>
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
    <section className="mx-auto max-w-6xl px-6 pt-24 md:pt-32">
      <h2 className="text-4xl font-extrabold tracking-tight sm:text-5xl">
        {title}
      </h2>
      <p className="mt-4 mb-10 max-w-[60ch] text-lg text-fd-muted-foreground">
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
  marks,
}: {
  path: string;
  code: string;
  lang: "ts" | "tsx";
  /** Text to highlight, once each: what ties the two files together. */
  marks: string[];
}) {
  const html = await codeToHtml(code, {
    lang,
    themes: { light: "vitesse-light", dark: "vitesse-dark" },
    defaultColor: false,
    decorations: marks.map((mark) => {
      const start = code.indexOf(mark);
      const length = mark.replace(/[:>]$/, "").length;
      return { start, end: start + length, properties: { class: "marked" } };
    }),
  });

  return (
    <figure className={cn(CARD, "min-w-0 overflow-hidden")}>
      <figcaption className="border-b border-fd-border px-5 py-3 font-mono text-sm text-fd-muted-foreground">
        {path}
      </figcaption>
      <div
        className="overflow-x-auto py-4 text-[13px] leading-relaxed [&_code]:block [&_code]:min-w-max [&_code]:px-5 [&_.line]:px-0! [&_pre]:bg-transparent! [&_pre]:p-0 [&_span]:text-(--shiki-light) dark:[&_span]:text-(--shiki-dark)"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </figure>
  );
}

function StackRow({ label, links }: { label: string; links: StackLink[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-[9rem_minmax(0,1fr)]">
      <h3 className="pt-2 text-xl font-bold">{label}</h3>
      <ul className="flex flex-wrap gap-2.5">
        {links.map(({ name, href, logo }) => (
          <li key={name}>
            <Link
              href={href}
              className="flex h-11 items-center gap-2.5 rounded-xl border-2 border-fd-border bg-fd-card px-3.5 font-medium transition-colors hover:border-fd-primary"
            >
              {logo && <Logo name={logo} className="size-5" />}
              {name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
