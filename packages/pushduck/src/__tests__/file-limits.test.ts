/**
 * @fileoverview A route's limits, as a client sees them.
 *
 * `.maxFiles()` was stored and never read, so a route limited to one file
 * signed every file it was sent. Every refusal also shared one code, so a
 * client could not tell "too big" from "wrong type" without parsing English.
 */
import { afterEach, describe, expect, it, vi } from "bun:test";
import { createUploadConfig } from "../core/config/upload-config";
import { resetS3Client } from "../core/storage/client";

afterEach(() => resetS3Client());

const { upload } = createUploadConfig()
  .provider("aws", {
    bucket: "test-bucket",
    region: "us-east-1",
    accessKeyId: "key",
    secretAccessKey: "secret",
  })
  .build();

const png = (size = 10) => ({ name: "a.png", size, type: "image/png" });

async function send(
  route: Parameters<typeof upload.createRouter>[0][string],
  body: unknown,
  action = "presign",
) {
  const { handlers } = upload.createRouter({ r: route });
  const response = await handlers.POST(
    new Request(`http://localhost/api/upload?route=r&action=${action}`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );
  return { status: response.status, body: await response.json() };
}

describe("a file as the client sent it", () => {
  const noSvg = upload
    .image()
    .refine(({ file }) => file.type !== "image/svg+xml", "No SVG");
  const svg = { name: "a.svg", size: 10, type: "image/SVG+XML" };

  it("reaches .refine() with its type in lower case", async () => {
    const { body } = await send(noSvg, { files: [svg, png()] });
    expect(body.results).toMatchObject([
      { success: false, code: "VALIDATION_FAILED", error: "No SVG" },
      { success: true },
    ]);

    const parts = await send(noSvg, { file: svg }, "multipart-init");
    expect(parts.status).toBe(400);
    expect(parts.body).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("is refused without a type, and the rest of the batch is signed", async () => {
    const { status, body } = await send(upload.image(), {
      files: [{ name: "a.png", size: 10 }, null, png()],
    });
    expect(status).toBe(200);
    expect(body.results).toMatchObject([
      { success: false, code: "FILE_TYPE_NOT_ALLOWED" },
      { success: false, code: "FILE_TYPE_NOT_ALLOWED" },
      { success: true },
    ]);
  });

  it("does not crash without a name", async () => {
    const { status, body } = await send(upload.file().accept([".png"]), {
      files: [{ size: 10, type: "image/png" }, png()],
    });
    expect(status).toBe(200);
    expect(body.results).toMatchObject([
      { success: false, code: "FILE_TYPE_NOT_ALLOWED" },
      { success: true },
    ]);
  });
});

describe(".maxFiles()", () => {
  it("signs a batch at the limit", async () => {
    const { status, body } = await send(upload.image().maxFiles(2), {
      files: [png(), png()],
    });
    expect(status).toBe(200);
    expect(body.results).toHaveLength(2);
  });

  it("refuses the whole batch over it, before running middleware", async () => {
    const middleware = vi.fn(() => ({}));
    const { status, body } = await send(
      upload.image().maxFiles(2).middleware(middleware),
      { files: [png(), png(), png()] },
    );
    expect(status).toBe(400);
    expect(body).toMatchObject({
      code: "TOO_MANY_FILES",
      meta: { limit: 2, actual: 3 },
    });
    expect(middleware).not.toHaveBeenCalled();
  });

  it("holds whatever is chained after it", async () => {
    const { status } = await send(
      upload.file().maxFiles(1).maxSize("1MB").accept(["image/*"]),
      { files: [png(), png()] },
    );
    expect(status).toBe(400);
  });

  it("means no limit when not set", async () => {
    const { status } = await send(upload.image(), {
      files: Array.from({ length: 50 }, () => png()),
    });
    expect(status).toBe(200);
  });
});

describe("a refused file's code", () => {
  const cases = [
    ["too large", upload.image().maxSize("1KB"), png(2048), "FILE_TOO_LARGE"],
    [
      "wrong type",
      upload.image(),
      { ...png(), type: "text/plain" },
      "FILE_TYPE_NOT_ALLOWED",
    ],
    [
      "wrong extension",
      upload.file().accept([".pdf"]),
      png(),
      "FILE_TYPE_NOT_ALLOWED",
    ],
  ] as const;

  for (const [why, route, file, code] of cases) {
    it(`${why}: ${code}, in both upload paths`, async () => {
      const single = await send(route, { files: [file] });
      expect(single.status).toBe(200);
      expect(single.body.results[0]).toMatchObject({ success: false, code });

      const parts = await send(route, { file }, "multipart-init");
      expect(parts.body.code).toBe(code);
    });
  }
});
