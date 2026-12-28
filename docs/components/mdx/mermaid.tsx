"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

/** The site's palette. Mermaid mixes colours itself, so it needs real ones. */
const LIGHT = {
  primaryColor: "#fff1cf",
  primaryTextColor: "#2b2413",
  primaryBorderColor: "#2b2413",
  lineColor: "#625d4c",
  secondaryColor: "#e3ebe2",
  tertiaryColor: "#fafbf8",
  noteBkgColor: "#e3ebe2",
  noteTextColor: "#2b2413",
};
const DARK = {
  darkMode: true,
  background: "#121a17",
  primaryColor: "#1b4a3e",
  primaryTextColor: "#efeee3",
  primaryBorderColor: "#a5b1a7",
  lineColor: "#a5b1a7",
  secondaryColor: "#26352f",
  tertiaryColor: "#18211e",
  noteBkgColor: "#26352f",
  noteTextColor: "#efeee3",
};

/** The theme is a class on `<html>`, so follow that. */
function subscribeToTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ["class"] });
  return () => observer.disconnect();
}

function useIsDark() {
  return useSyncExternalStore(
    subscribeToTheme,
    () => document.documentElement.classList.contains("dark"),
    () => false,
  );
}

export function Mermaid({ diagram }: { diagram: string }) {
  const id = useId();
  const [svg, setSvg] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const isDark = useIsDark();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let current = true;

    async function renderDiagram(container: HTMLDivElement) {
      const { default: mermaid } = await import("mermaid");

      try {
        // configure mermaid
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "loose",
          theme: "base",
          themeVariables: {
            // Resolved, because labels are measured outside this element.
            fontFamily: getComputedStyle(container).fontFamily,
            fontSize: "15px",
            ...(isDark ? DARK : LIGHT),
          },
        });

        const { svg, bindFunctions } = await mermaid.render(
          id,
          diagram.replaceAll("\\n", "\n"),
        );

        if (!current) return;
        setSvg(svg);
        bindFunctions?.(container);
      } catch (error) {
        console.error("Error while rendering mermaid", error);
      }
    }

    void renderDiagram(container);
    return () => {
      current = false;
    };
  }, [diagram, id, isDark]);

  return (
    <div
      ref={containerRef}
      className="mt-6 [&>svg]:mx-auto"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
