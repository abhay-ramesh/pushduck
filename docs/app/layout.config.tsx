import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";

/** What the home and docs layouts share. */
export const baseOptions: BaseLayoutProps = {
  githubUrl: "https://github.com/abhay-ramesh/pushduck",
  nav: {
    title: (
      <span className="flex items-center gap-2.5">
        <img
          src="/logo.svg"
          alt=""
          width={32}
          height={32}
          className="dark:hidden"
        />
        <img
          src="/logo-dark.svg"
          alt=""
          width={32}
          height={32}
          className="hidden dark:block"
        />
        <span className="font-display text-xl font-bold">Pushduck</span>
      </span>
    ),
  },
  links: [
    { text: "Docs", url: "/docs/quick-start", on: "nav" },
    { text: "Recipes", url: "/docs/recipes", on: "nav" },
    { text: "Providers", url: "/docs/providers", on: "nav" },
  ],
};
