"use client";

import { Star } from "lucide-react";
import { useEffect, useState } from "react";

export function GitHubStars() {
  const [stars, setStars] = useState<number | null>(null);

  useEffect(() => {
    async function fetchStars() {
      try {
        const response = await fetch(
          "https://api.github.com/repos/abhay-ramesh/pushduck",
        );
        const data = await response.json();
        setStars(data.stargazers_count);
      } catch (error) {
        console.error("Failed to fetch GitHub stars:", error);
      }
    }

    void fetchStars();
  }, []);

  return (
    <a
      href="https://github.com/abhay-ramesh/pushduck"
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 rounded-md overflow-hidden border border-border hover:border-primary/50 transition-colors group"
      title="Star Pushduck on GitHub"
    >
      {/* Star Button */}
      <div className="flex items-center gap-1.5 px-3 py-2 bg-card hover:bg-muted transition-colors">
        {/* <Star className="w-4 h-4 text-muted-foreground group-hover:text-yellow-500 group-hover:fill-yellow-500 transition-all" /> */}
        <GitHubMark className="w-4 h-4 text-muted-foreground transition-all" />
        <span className="text-sm font-medium">GitHub</span>
      </div>

      {/* Star Count */}
      <div className="px-3 flex items-center gap-1 py-2 bg-muted text-sm font-medium tabular-nums border-l">
        <Star className="group-hover:w-4 -ml-1 group-hover:ml-0 w-0 opacity-0 group-hover:opacity-100 h-4 text-muted-foreground group-hover:text-yellow-500 group-hover:fill-yellow-500 transition-all" />
        {stars !== null ? stars.toLocaleString() : "..."}
      </div>
    </a>
  );
}

/** lucide dropped its brand icons in 1.0. */
function GitHubMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden
      className={className}
    >
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}
