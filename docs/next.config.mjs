import { createMDX } from "fumadocs-mdx/next";
import createJiti from "jiti";
import { fileURLToPath } from "node:url";

const jiti = createJiti(fileURLToPath(import.meta.url));

// Import env here to validate during build. Using jiti we can import .ts files
jiti("./lib/env.ts");

const withMDX = createMDX();

/** @type {import('next').NextConfig} */
const config = {
  reactStrictMode: true,
  // This is required to support PostHog trailing slash API requests
  skipTrailingSlashRedirect: true,
  async redirects() {
    return [
      {
        source: "/discord",
        destination: "https://discord.gg/CXu3432XGM",
        permanent: false, // Use 302 so you can easily change the Discord invite later
      },
      {
        source: "/upload",
        destination: "/docs/examples",
        permanent: true,
      },
      {
        source: "/docs/manual-setup",
        destination: "/docs/quick-start",
        permanent: true,
      },
      ...["s3-router", "configuration/server-router"].map((page) => ({
        source: `/docs/api/${page}`,
        destination: "/docs/api/routes",
        permanent: true,
      })),
      {
        // The `type` of every problem the server returns: a promise made on
        // the wire, so it stays put while the docs behind it can move.
        source: "/errors/:code*",
        destination: "/docs/errors/:code*",
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/docs/:path*.mdx",
        destination: "/llms.mdx/:path*",
      },
      {
        source: "/ingest/static/:path*",
        destination: "https://us-assets.i.posthog.com/static/:path*",
      },
      {
        source: "/ingest/:path*",
        destination: "https://us.i.posthog.com/:path*",
      },
      {
        source: "/ingest/decide",
        destination: "https://us.i.posthog.com/decide",
      },
    ];
  },
};

export default withMDX(config);
