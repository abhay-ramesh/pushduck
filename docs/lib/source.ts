import { loader } from "fumadocs-core/source";
import { defineDocs } from "fumadocs-mdx/macro";
import { icons } from "lucide-react";
import { createElement } from "react";
import { hasLogo, Logo } from "./logos";

const docs = defineDocs({
  dir: "content/docs",
});

// See https://fumadocs.dev/docs/headless/source-api for more info
export const source = loader({
  // it assigns a URL to your pages
  baseUrl: "/docs",
  source: docs.toFumadocsSource(),
  icon(icon) {
    if (!icon) return;

    // Keyed, because Fumadocs renders the icon inside an array of children.
    if (hasLogo(icon)) return createElement(Logo, { key: icon, name: icon });
    if (icon in icons) {
      return createElement(icons[icon as keyof typeof icons], { key: icon });
    }
  },
});
