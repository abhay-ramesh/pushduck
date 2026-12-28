/**
 * @fileoverview Listing, deleting and checking files through `storage`, against
 * an in-memory S3 that returns at most 1000 keys per request, as S3 does.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { createUploadConfig } from "../core/config/upload-config";
import { UploadError } from "../core/errors";
import { installFakeStorage, type FakeStorage } from "./fixtures/fake-storage";

const { storage, upload } = createUploadConfig()
  .provider("minio", {
    endpoint: "http://storage.test:9000",
    bucket: "files",
    accessKeyId: "key",
    secretAccessKey: "secret",
  })
  .build();

let fake: FakeStorage;
beforeEach(() => {
  fake = installFakeStorage({ bucket: "files" });
});
afterEach(() => fake.restore());

const put = (key: string, size = 1, type?: string) =>
  fake.upload(key, new Uint8Array(size), type);
const putMany = (prefix: string, count: number) =>
  Promise.all(
    Array.from({ length: count }, (_, i) =>
      put(`${prefix}${String(i).padStart(5, "0")}.txt`),
    ),
  );
const keysOf = (files: Array<{ key: string }>) => files.map(({ key }) => key);
const caught = (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (error: unknown) => error as UploadError,
  );

/** The next request is refused the way S3 refuses it. */
const refuse = (status: number, code: string) =>
  vi.mocked(fetch).mockImplementationOnce(
    (async () =>
      new Response(`<Error><Code>${code}</Code></Error>`, {
        status,
      })) as unknown as typeof fetch,
  );

describe("listing more than S3 returns at once", () => {
  beforeEach(() => putMany("many/", 2500));

  it("list.files goes on until maxFiles", async () => {
    expect(await storage.list.files({ maxFiles: 2200 })).toHaveLength(2200);
    expect(await storage.list.files({ maxFiles: 9000 })).toHaveLength(2500);
  });

  it("list.files stops at 1000 unless told otherwise, in one request", async () => {
    expect(await storage.list.files()).toHaveLength(1000);
    expect(fake.requests).toHaveLength(1);
  });

  it("filters look at every file", async () => {
    await put("many/99999.png", 5000);
    expect(keysOf(await storage.list.byExtension("png"))).toEqual([
      "many/99999.png",
    ]);
    expect(keysOf(await storage.list.bySize(4000))).toEqual(["many/99999.png"]);
    expect(await storage.list.byDate(undefined, new Date(1))).toHaveLength(
      2501,
    );
  });

  it("list.paginated walks the whole bucket, page by page", async () => {
    const seen = new Set<string>();
    let continuationToken: string | undefined;
    do {
      const page = await storage.list.paginated({
        pageSize: 700,
        continuationToken,
      });
      keysOf(page.files).forEach((key) => seen.add(key));
      expect(page.isTruncated).toBe(page.continuationToken !== undefined);
      continuationToken = page.continuationToken;
    } while (continuationToken);
    expect(seen.size).toBe(2500);
  });

  it("list.directories finds more than 1000", async () => {
    await Promise.all(
      Array.from({ length: 1200 }, (_, i) => put(`dirs/${i}/a.txt`)),
    );
    expect(await storage.list.directories("dirs")).toHaveLength(1200);
  });

  it("delete.byPrefix deletes them all, and only them", async () => {
    await put("other/keep.txt");
    const result = await storage.delete.byPrefix("many/");
    expect(result).toMatchObject({ filesFound: 2500, isTruncated: false });
    expect([...fake.objects.keys()]).toEqual(["other/keep.txt"]);
  });

  it("delete.byPrefix says when maxFiles left some behind", async () => {
    expect(
      await storage.delete.byPrefix("many/", { maxFiles: 2000 }),
    ).toMatchObject({ filesFound: 2000, isTruncated: true });
    expect(fake.objects.size).toBe(500);
  });
});

describe("file names XML has to escape", () => {
  const names = ["a&b.png", "it's <new>.png", "&lt;.png", '"q".png'];

  it("are listed as they are, and can be deleted", async () => {
    await Promise.all(names.map((name) => put(`x/${name}`)));
    const files = await storage.list.files({ prefix: "x/" });
    expect(new Set(keysOf(files))).toEqual(
      new Set(names.map((name) => `x/${name}`)),
    );

    const { deleted } = await storage.delete.byPrefix("x/");
    expect(new Set(deleted)).toEqual(new Set(keysOf(files)));
    expect(fake.objects.size).toBe(0);
  });

  it("are right in directories too", async () => {
    await put("x/R&D/plan.pdf");
    expect(await storage.list.directories("x")).toEqual(["x/R&D/"]);
  });
});

describe("includeMetadata", () => {
  it("adds type and metadata, and costs a request per file", async () => {
    await put("a.png", 1, "image/png");
    fake.objects.get("a.png")!.metadata = { owner: "u1" };
    await put("b.pdf", 1, "application/pdf");

    const [plain] = await storage.list.files();
    expect(plain.contentType).toBeUndefined();
    expect(fake.requests).toHaveLength(1);

    const files = await storage.list.files({ includeMetadata: true });
    expect(files).toMatchObject([
      { key: "a.png", contentType: "image/png", metadata: { owner: "u1" } },
      { key: "b.pdf", contentType: "application/pdf" },
    ]);
    expect(fake.requests).toHaveLength(4);
  });
});

describe("delete.byPrefix without a prefix", () => {
  it("is refused before any request", async () => {
    await put("a.txt");
    const error = await caught(storage.delete.byPrefix(""));
    expect(error?.code).toBe("VALIDATION_FAILED");
    expect(fake.objects.size).toBe(1);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("validation.connection", () => {
  it("succeeds when the bucket can be listed", async () => {
    expect(await storage.validation.connection()).toEqual({ success: true });
  });

  it.each([
    [403, "InvalidAccessKeyId", "STORAGE_ACCESS_DENIED", /access key/],
    [403, "AccessDenied", "STORAGE_ACCESS_DENIED", /s3:ListBucket/],
    [404, "NoSuchBucket", "NOT_FOUND", /bucket does not exist/],
    [400, "BadRequest", "STORAGE_UNAVAILABLE", /400/],
  ] as const)("fails for a %i %s", async (status, code, ours, message) => {
    refuse(status, code);
    const result = await storage.validation.connection();
    expect(result).toMatchObject({ success: false, code: ours });
    expect(result.error).toMatch(message);
  });
});

describe("what a refused request reports", () => {
  it.each([
    ["delete.file", () => storage.delete.file("a.txt")],
    ["delete.files", () => storage.delete.files(["a.txt"])],
    ["list.files", () => storage.list.files()],
    ["list.directories", () => storage.list.directories()],
  ] as const)("%s", async (_name, call) => {
    refuse(403, "AccessDenied");
    const error = await caught(call());
    expect(error).toBeInstanceOf(UploadError);
    expect(error?.code).toBe("STORAGE_ACCESS_DENIED");
    expect(error?.retryable).toBe(false);
  });

  it("a file that is already gone counts as deleted", async () => {
    refuse(404, "NoSuchKey");
    await expect(storage.delete.file("gone.txt")).resolves.toBeUndefined();
  });
});

describe("upload.presignedUrl metadata", () => {
  it("is signed, returned as headers, and stored", async () => {
    const { url, requiredHeaders } = await storage.upload.presignedUrl({
      key: "a.txt",
      metadata: { Owner: "u1" },
    });
    expect(requiredHeaders).toEqual({ "x-amz-meta-owner": "u1" });
    expect(new URL(url).searchParams.get("X-Amz-SignedHeaders")).toContain(
      "x-amz-meta-owner",
    );

    await fetch(url, { method: "PUT", headers: requiredHeaders, body: "hi" });
    expect((await storage.metadata.getInfo("a.txt")).metadata).toEqual({
      owner: "u1",
    });
  });

  it("from middleware never reaches the browser", async () => {
    const router = upload.createRouter({
      docs: upload.file().middleware(() => ({ secretPlan: "gold" })),
    });
    const response = await router.handlers.POST(
      new Request("http://app.test/api/upload?route=docs&action=presign", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          files: [{ name: "a.txt", size: 2, type: "text/plain" }],
        }),
      }),
    );
    const [result] = (
      (await response.json()) as {
        results: Array<{ presignedUrl: string; requiredHeaders: object }>;
      }
    ).results;
    expect(Object.keys(result.requiredHeaders)).toEqual(["Content-Type"]);
    expect(result.presignedUrl).not.toContain("x-amz-meta");
  });
});
