import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

/** A share image: the site's yellow field, a title, and the duck. */
export async function shareImage(title: string, description?: string) {
  const mascot = await readFile(
    join(process.cwd(), "public/pushduck-mascot.png"),
    "base64",
  );
  const logo = await readFile(join(process.cwd(), "public/logo.svg"), "base64");

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "space-between",
        padding: "72px 48px 72px 80px",
        background: "#ffd062",
        color: "#2b2413",
      }}
    >
      <div
        style={{
          width: 690,
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", fontSize: 32 }}>
          <img
            src={`data:image/svg+xml;base64,${logo}`}
            alt=""
            width={56}
            height={56}
            style={{ marginRight: 16 }}
          />
          pushduck.org
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div
            style={{
              display: "flex",
              fontSize: title.length > 26 ? 72 : 92,
              lineHeight: 1.02,
              letterSpacing: "-0.035em",
            }}
          >
            {title}
          </div>
          {description && (
            <div
              style={{
                display: "flex",
                marginTop: 28,
                fontSize: 29,
                lineHeight: 1.35,
              }}
            >
              {description}
            </div>
          )}
        </div>
      </div>
      <img
        src={`data:image/png;base64,${mascot}`}
        alt=""
        width={360}
        height={407}
      />
    </div>,
    { width: 1200, height: 630 },
  );
}
