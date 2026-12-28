import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import Image from "next/image";

/** What the home and docs layouts share. */
export const baseOptions: BaseLayoutProps = {
  githubUrl: "https://github.com/abhay-ramesh/pushduck",
  nav: {
    title: (
      <span className="flex items-center gap-2.5">
        <Image src="/pushduck-mascot.png" alt="" width={30} height={30} />
        <span className="font-display text-lg font-bold">Pushduck</span>
      </span>
    ),
  },
  links: [
    { text: "Docs", url: "/docs/quick-start", on: "nav" },
    { text: "Recipes", url: "/docs/recipes", on: "nav" },
    { text: "Providers", url: "/docs/providers", on: "nav" },
  ],
};
