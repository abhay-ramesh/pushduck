import { RootProvider } from "fumadocs-ui/provider/next";
import type { Metadata } from "next";
import { Gabarito, Instrument_Sans, JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { siteDescription, siteTitle } from "@/lib/metadata";
import "./global.css";

const title = Gabarito({ subsets: ["latin"], variable: "--font-title" });
const body = Instrument_Sans({ subsets: ["latin"], variable: "--font-body" });
const code = JetBrains_Mono({ subsets: ["latin"], variable: "--font-code" });

export const metadata: Metadata = {
  title: {
    default: siteTitle,
    template: "%s | Pushduck",
  },
  description: siteDescription,
  authors: [{ name: "Abhay Ramesh" }],
  creator: "Abhay Ramesh",
  metadataBase: new URL("https://pushduck.org"),
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://pushduck.org",
    title: siteTitle,
    description: siteDescription,
    siteName: "Pushduck",
    images: [
      {
        url: "/og-image",
        width: 1200,
        height: 630,
        alt: siteTitle,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
    images: ["/og-image"],
    creator: "@abhayramesh",
  },
  manifest: "/site.webmanifest",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${title.variable} ${body.variable} ${code.variable}`}
      suppressHydrationWarning
    >
      <body className="flex min-h-screen flex-col font-sans">
        <RootProvider>{children}</RootProvider>
      </body>
    </html>
  );
}
