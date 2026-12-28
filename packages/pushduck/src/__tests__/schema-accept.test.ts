/**
 * @fileoverview What `accept` lets through, from every way of spelling it.
 *
 * `.accept()` and the `accept` constraint both mirror HTML `<input accept>`, so
 * apps declare the list once — usually `as const` — and hand the same array to
 * the route and to the file input. These pin down that the list is read the
 * same way whichever form it arrives in. The compile-time half (that a
 * readonly list is accepted at all) is in `readonly-arrays.test-d.ts`.
 */

import { describe, expect, it } from "bun:test";
import { fileRoute, imageRoute, type UploadRoute } from "../core/router/route";

const LOGO_ACCEPT = ["image/png", "image/svg+xml"] as const;
const DOCUMENTS = [".pdf", ".docx"] as const;

function file(name: string, type: string): File {
  return new File(["x"], name, { type });
}

async function accepts(schema: UploadRoute, input: File): Promise<boolean> {
  return (await schema.validate(input)).success;
}

describe("accept", () => {
  it("reads an `as const` MIME list on an image schema", async () => {
    const schema = imageRoute().accept(LOGO_ACCEPT);

    expect(await accepts(schema, file("logo.png", "image/png"))).toBe(true);
    expect(await accepts(schema, file("logo.svg", "image/svg+xml"))).toBe(true);
    expect(await accepts(schema, file("logo.gif", "image/gif"))).toBe(false);
  });

  it("reads an `as const` extension list on a file schema", async () => {
    const schema = fileRoute().accept(DOCUMENTS);

    expect(await accepts(schema, file("a.pdf", "application/pdf"))).toBe(true);
    expect(await accepts(schema, file("a.txt", "text/plain"))).toBe(false);
  });

  it("reads the constraint the same way as the method", async () => {
    const viaMethod = fileRoute().accept(DOCUMENTS);
    const viaConstraint = fileRoute({ accept: DOCUMENTS });

    for (const input of [
      file("a.pdf", "application/pdf"),
      file("a.txt", "text/plain"),
    ]) {
      expect(await accepts(viaConstraint, input)).toBe(
        await accepts(viaMethod, input),
      );
    }
  });

  it("takes a single string", async () => {
    const schema = fileRoute().accept("application/pdf");

    expect(await accepts(schema, file("a.pdf", "application/pdf"))).toBe(true);
    expect(await accepts(schema, file("a.png", "image/png"))).toBe(false);
  });

  it("matches either side of a single mixed accept list", async () => {
    const viaMethod = fileRoute().accept(["image/png", ".svg"]);
    const viaConstraint = fileRoute({
      accept: ["image/png", ".svg"],
    });
    const viaImageMethod = imageRoute().accept(["image/png", ".svg"]);

    for (const schema of [viaMethod, viaConstraint, viaImageMethod]) {
      expect(await accepts(schema, file("logo.png", "image/png"))).toBe(true);
      expect(await accepts(schema, file("logo.svg", "image/svg+xml"))).toBe(
        true,
      );
      expect(await accepts(schema, file("logo.svg", ""))).toBe(true);
      expect(await accepts(schema, file("logo.gif", "image/gif"))).toBe(false);
    }
  });

  it("matches a wildcard type or an extension in a mixed list", async () => {
    const schema = fileRoute().accept(["image/*", ".pdf"]);

    expect(await accepts(schema, file("photo.webp", "image/webp"))).toBe(true);
    expect(await accepts(schema, file("doc.pdf", "application/pdf"))).toBe(
      true,
    );
    expect(
      await accepts(schema, file("doc.pdf", "application/octet-stream")),
    ).toBe(true);
    expect(await accepts(schema, file("notes.txt", "text/plain"))).toBe(false);
  });

  it("treats every spelling of an extension or type as the same", async () => {
    const pdf = file("a.pdf", "application/pdf");
    for (const constraints of [
      { allowedExtensions: [".pdf"] },
      { allowedExtensions: ["pdf"] },
      { allowedExtensions: [".PDF"] },
      { accept: [".PDF"] },
      { allowedTypes: ["Application/PDF"] },
      { accept: ["APPLICATION/*"] },
    ]) {
      const schema = fileRoute(constraints);
      expect(await accepts(schema, pdf)).toBe(true);
      expect(await accepts(schema, file("a.png", "image/png"))).toBe(false);
      expect(await accepts(schema.maxSize("1MB"), pdf)).toBe(true);
    }
  });

  it("replaces the whole earlier list", async () => {
    const png = file("a.png", "image/png");
    const pdf = file("a.pdf", "application/pdf");

    // A later list used to replace the types and keep the extensions, so the
    // first of these refused the only file it allowed.
    const narrowed = fileRoute()
      .accept(["image/*", ".pdf"])
      .accept(["image/png"]);
    expect(await accepts(narrowed, png)).toBe(true);
    expect(await accepts(narrowed, pdf)).toBe(false);

    const switched = imageRoute().accept([".pdf"]);
    expect(await accepts(switched, pdf)).toBe(true);
    expect(await accepts(switched, png)).toBe(false);
  });
});
