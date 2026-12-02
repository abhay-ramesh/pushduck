import { baseUrl } from "@/lib/metadata";
import type { MetadataRoute } from "next";

/**
 * Everything is open to every crawler, AI ones included: these are public
 * docs for a library, and an assistant that has read them writes correct
 * pushduck code. The upload demo's API is the one thing not worth crawling.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/"] }],
    sitemap: new URL("/sitemap.xml", baseUrl).toString(),
    host: baseUrl.origin,
  };
}
