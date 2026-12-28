import { cn } from "@/lib/cn";
import type { ReactNode } from "react";

/**
 * Framework and provider logos, served from `public/logos` so that no other
 * site can break them or see who reads the docs. The keys are what a page's
 * `icon` field names.
 */
const FILES: Record<string, string> = {
  nextjs: "nextjs.svg",
  remix: "remix.png",
  svelte: "svelte.svg",
  nuxtjs: "nuxt.svg",
  "tanstack-start": "tanstack.png",
  "solidjs-start": "solid.svg",
  qwik: "qwik.png",
  astro: "astro.png",
  fresh: "fresh.svg",
  hono: "hono.svg",
  elysia: "elysia.svg",
  bun: "bun.svg",
  "nitro-h3": "nitro.svg",
  express: "express.svg",
  fastify: "fastify.png",
  expo: "expo.png",
  trpc: "trpc.svg",
  go: "go.svg",
  python: "python.svg",
  react: "react.svg",
  vue: "vue.svg",
  javascript: "javascript.svg",
  aws: "aws.svg",
  "cloudflare-r2": "cloudflare.svg",
  digitalocean: "digitalocean.svg",
  gcs: "google-cloud.svg",
  minio: "minio.svg",
  neon: "neon.svg",
};

/** Drawn in black, so they need inverting on a dark background. */
const BLACK = new Set(["nextjs", "express"]);

export function hasLogo(name: string): boolean {
  return Object.hasOwn(FILES, name);
}

/** Decorative: the name is always written beside it. */
export function Logo({
  name,
  className = "size-4",
}: {
  name: string;
  className?: string;
}): ReactNode {
  return (
    <img
      src={`/logos/${FILES[name]}`}
      alt=""
      loading="lazy"
      width={16}
      height={16}
      className={cn(
        "shrink-0 rounded-[3px] object-contain",
        BLACK.has(name) && "dark:invert",
        className,
      )}
    />
  );
}
