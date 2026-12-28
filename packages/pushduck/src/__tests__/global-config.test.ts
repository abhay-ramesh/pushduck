/**
 * @fileoverview `.defaults()`, `.hooks()` and `.security()` do something.
 *
 * All three were documented, stored on the config, and read by nothing. The
 * provider guides showed `.defaults({ maxFileSize: "10MB" })`, so an app that
 * followed them believed it had a limit and had none. Each is tested here
 * through the HTTP handler, on both transfer strategies, because a setting
 * that holds for small files only is the same bug again.
 */

import { afterEach, describe, expect, it, vi } from "bun:test";
import {
  createUploadConfig,
  type UploadConfig,
} from "../core/config/upload-config";
import { resetS3Client } from "../core/storage/client";
import { installFakeStorage, type FakeStorage } from "./fixtures/fake-storage";

let storage: FakeStorage | undefined;
afterEach(() => {
  storage?.restore();
  storage = undefined;
  resetS3Client();
});

const MB = 1024 * 1024;

function builder(
  config: Pick<UploadConfig, "defaults" | "hooks" | "security"> = {},
) {
  const base = createUploadConfig().provider("aws", {
    bucket: "test-bucket",
    region: "us-east-1",
    accessKeyId: "key",
    secretAccessKey: "secret",
  });
  if (config.defaults) base.defaults(config.defaults);
  if (config.hooks) base.hooks(config.hooks);
  if (config.security) base.security(config.security);
  return base.build().upload;
}

interface Router {
  handlers: { POST(request: Request): Promise<Response> };
}

async function call(
  router: Router,
  action: string,
  body: unknown,
  headers: Record<string, string> = {},
) {
  const response = await router.handlers.POST(
    new Request(
      `https://app.example.com/api/upload?route=files&action=${action}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
      },
    ),
  );
  return { status: response.status, body: await response.json() };
}

const file = (
  over: Partial<{ name: string; size: number; type: string }> = {},
) => ({
  name: "report.pdf",
  size: 1000,
  type: "application/pdf",
  ...over,
});

describe(".defaults()", () => {
  it("limits the size on a route that sets no limit", async () => {
    const upload = builder({ defaults: { maxFileSize: "1MB" } });
    const router = upload.createRouter({ files: upload.file() });

    const { body } = await call(router, "presign", {
      files: [file(), file({ size: 2 * MB })],
    });

    expect(body.results[0].success).toBe(true);
    expect(body.results[1]).toMatchObject({
      success: false,
      code: "VALIDATION_FAILED",
    });
  });

  it("limits a multipart upload the same way", async () => {
    const upload = builder({ defaults: { maxFileSize: "1MB" } });
    const router = upload.createRouter({ files: upload.file() });

    const { status } = await call(router, "multipart-init", {
      file: file({ size: 200 * MB }),
    });
    expect(status).toBe(400);
  });

  it("removes a stored object that turned out larger", async () => {
    storage = installFakeStorage({ bucket: "test-bucket" });
    const upload = builder({ defaults: { maxFileSize: 1500 } });
    const router = upload.createRouter({ files: upload.file() });
    const { body } = await call(router, "presign", { files: [file()] });
    const { key, completionToken } = body.results[0];
    await storage.upload(key, new Uint8Array(5000), "application/pdf");

    const done = await call(router, "complete", {
      completions: [{ key, file: file(), completionToken }],
    });

    expect(done.body.results[0].success).toBe(false);
    expect(storage.objects.has(key)).toBe(false);
  });

  it("gives way to the route's own limit, higher or lower", async () => {
    const upload = builder({ defaults: { maxFileSize: "1MB" } });
    const router = upload.createRouter({ files: upload.file().maxSize("5MB") });

    const { body } = await call(router, "presign", {
      files: [file({ size: 4 * MB }), file({ size: 6 * MB })],
    });
    expect(body.results.map((r: { success: boolean }) => r.success)).toEqual([
      true,
      false,
    ]);
  });

  it("restricts types only where the route doesn't", async () => {
    const upload = builder({
      defaults: { allowedFileTypes: ["application/pdf"] },
    });
    const png = { files: [file({ name: "a.png", type: "image/png" })] };

    const open = await call(
      upload.createRouter({ files: upload.file() }),
      "presign",
      png,
    );
    expect(open.body.results[0].success).toBe(false);

    const images = await call(
      upload.createRouter({ files: upload.image() }),
      "presign",
      png,
    );
    expect(images.body.results[0].success).toBe(true);
  });

  it("adds metadata under what middleware returns", async () => {
    const seen = vi.fn();
    const upload = builder({
      defaults: { metadata: { app: "crm", tier: "free" } },
    });
    const router = upload.createRouter({
      files: upload
        .file()
        .middleware(async () => ({ tier: "pro" }))
        .onStart(({ metadata }) => void seen(metadata)),
    });

    await call(router, "presign", {
      files: [file()],
      metadata: { tier: "forged" },
    });
    expect(seen).toHaveBeenCalledWith({ app: "crm", tier: "pro" });
  });
});

describe(".hooks()", () => {
  it("runs before the route's own hook, for start and completion", async () => {
    storage = installFakeStorage({ bucket: "test-bucket" });
    const order: string[] = [];
    const upload = builder({
      hooks: {
        onUploadStart: () => void order.push("global start"),
        onUploadComplete: ({ storagePath }) =>
          void order.push(`global ${storagePath}`),
      },
    });
    const router = upload.createRouter({
      files: upload
        .file()
        .onStart(() => void order.push("route start"))
        .onComplete(
          ({ storagePath }) => void order.push(`route ${storagePath}`),
        ),
    });

    const { body } = await call(router, "presign", { files: [file()] });
    const { key, completionToken } = body.results[0];
    await storage.upload(key, new Uint8Array(1000), "application/pdf");
    await call(router, "complete", {
      completions: [{ key, file: file(), completionToken }],
    });

    expect(order).toEqual([
      "global start",
      "route start",
      `global ${key}`,
      `route ${key}`,
    ]);
  });

  it("reports failures", async () => {
    const onUploadError = vi.fn();
    const upload = builder({ hooks: { onUploadError } });
    const router = upload.createRouter({ files: upload.file().maxSize(10) });

    await call(router, "presign", { files: [file()] });
    expect(onUploadError).toHaveBeenCalledTimes(1);
    expect(onUploadError.mock.calls[0][0].error).toBeInstanceOf(Error);
  });
});

describe(".security()", () => {
  it("requireAuth refuses a router with an unauthenticated route, naming it", () => {
    const upload = builder({ security: { requireAuth: true } });

    expect(() =>
      upload.createRouter({
        safe: upload.file().middleware(async () => ({})),
        open: upload.file(),
      }),
    ).toThrow(/no middleware.*: open\./);
    expect(() =>
      upload.createRouter({ safe: upload.file().middleware(async () => ({})) }),
    ).not.toThrow();
  });

  it.each([
    ["the app's own origin", "https://app.example.com", 200],
    ["a listed origin", "https://admin.example.org", 200],
    ["a wildcard match", "https://pr-1.preview.dev", 200],
    ["no Origin header", undefined, 200],
    ["another site", "https://evil.example", 403],
    [
      "a lookalike of a listed one",
      "https://admin.example.org.evil.example",
      403,
    ],
    ["an opaque origin", "null", 403],
  ])("allowedOrigins: %s", async (_, origin, status) => {
    const upload = builder({
      security: {
        allowedOrigins: ["https://admin.example.org", "https://*.preview.dev"],
      },
    });
    const router = upload.createRouter({ files: upload.file() });

    const response = await call(
      router,
      "presign",
      { files: [file()] },
      origin === undefined ? {} : { Origin: origin },
    );
    expect(response.status).toBe(status);
  });

  it("says that rateLimiting does nothing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    builder({ security: { rateLimiting: { maxUploads: 10 } } });
    expect(warn.mock.calls.flat().join()).toContain(
      "rateLimiting is not enforced",
    );
    warn.mockRestore();
  });
});
