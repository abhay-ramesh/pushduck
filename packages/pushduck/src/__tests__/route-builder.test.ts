/**
 * @fileoverview A route is one immutable value, whatever order it is built in.
 *
 * `upload.image()` used to return a schema that turned into a route at the
 * first `.middleware()`, `.paths()` or hook. Limits only existed on one side of
 * that line, every limit method rebuilt the schema without its `.refine()`
 * checks, and hooks were written onto the route they were called on. Each test
 * here failed under that design.
 */

import { describe, expect, it, spyOn } from "bun:test";
import { createUploadConfig } from "../core/config/upload-config";

const { upload } = createUploadConfig()
  .provider("aws", {
    bucket: "b",
    region: "us-east-1",
    accessKeyId: "k",
    secretAccessKey: "s",
  })
  .build();

const png = { name: "a.png", type: "image/png", size: 10 };

/** Presigns one file and returns the router's answer for it. */
async function presign(route: any, file = png) {
  const router = upload.createRouter({ r: route });
  const [result] = await router.generatePresignedUrls(
    "r",
    new Request("http://localhost/api/upload"),
    [file],
  );
  return result;
}

describe("refine()", () => {
  it("survives a limit set after it", async () => {
    const route = upload
      .file()
      .refine(({ file }) => file.name !== "a.png", "no a.png")
      .maxSize("1MB");

    expect(await presign(route)).toMatchObject({
      success: false,
      error: "no a.png",
    });
  });

  it("keeps every check, not only the last", async () => {
    const route = upload
      .file()
      .refine(({ file }) => file.name !== "a.png", "no a.png")
      .refine(() => true, "never");

    expect(await presign(route)).toMatchObject({
      success: false,
      error: "no a.png",
    });
  });

  it("can follow middleware", async () => {
    const route = upload
      .file()
      .middleware(() => ({ userId: "u1" }))
      .refine(() => false, "refused");

    expect(await presign(route)).toMatchObject({ error: "refused" });
  });
});

describe("chain order", () => {
  it("accepts limits after middleware, paths and hooks", async () => {
    const route = upload
      .image()
      .middleware(() => ({ userId: "u1" }))
      .paths({ prefix: ({ metadata }) => metadata.userId })
      .onComplete(() => {})
      .accept(["image/jpeg"])
      .maxSize("1KB")
      .maxFiles(1);

    expect(await presign(route)).toMatchObject({
      success: false,
      code: "FILE_TYPE_NOT_ALLOWED",
    });
    expect(
      await presign(route, { name: "a.jpg", type: "image/jpeg", size: 2048 }),
    ).toMatchObject({ success: false, code: "FILE_TOO_LARGE" });
    expect(
      await presign(route, { name: "a.jpg", type: "image/jpeg", size: 10 }),
    ).toMatchObject({
      success: true,
      key: expect.stringMatching(/^u1\/a-\w{10}\.jpg$/),
    });
  });
});

describe("immutability", () => {
  it("does not leak a hook into the route it was derived from", async () => {
    const seen: string[] = [];
    const base = upload.image().middleware(() => ({}));
    const avatar = base.onStart(() => void seen.push("avatar"));
    const cover = base.onStart(() => void seen.push("cover"));

    await presign(avatar);
    await presign(cover);
    await presign(base);

    expect(seen).toEqual(["avatar", "cover"]);
  });

  it("does not leak requireCompletionToken(false)", async () => {
    const base = upload.image().middleware(() => ({}));
    base.requireCompletionToken(false);
    const router = upload.createRouter({ r: base });

    await expect(
      router.handleUploadComplete("r", new Request("http://localhost/"), [
        { key: "someone-elses.png", file: png },
      ]),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("limits", () => {
  it("image({ accept }) narrows what an image route takes", async () => {
    const route = upload.image({ accept: ["image/jpeg"] });
    expect(await presign(route)).toMatchObject({
      code: "FILE_TYPE_NOT_ALLOWED",
    });
  });

  it("refuses a size it cannot read when the route is defined", () => {
    // It used to surface as a validation failure on every upload.
    expect(() => upload.file().maxSize("5 megs")).toThrow(/5 megs/);
  });
});

describe("onProgress()", () => {
  it("says it is never called, instead of accepting a hook in silence", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    upload.file().onProgress(() => {});
    expect(warn.mock.calls.flat().join()).toMatch(/never called/);
    warn.mockRestore();
  });
});
