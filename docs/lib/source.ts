import { loader } from "fumadocs-core/source";
import { defineDocs } from "fumadocs-mdx/macro";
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
    // Only products get one, so that a picture in the sidebar means something.
    // Keyed, because Fumadocs renders the icon inside an array of children.
    if (icon && hasLogo(icon)) {
      return createElement(Logo, { key: icon, name: icon });
    }
  },
});
