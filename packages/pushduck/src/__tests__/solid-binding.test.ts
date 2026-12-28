/**
 * @fileoverview SolidJS binding tests.
 *
 * Two Solid-specific claims are asserted here, both of which distinguish this
 * binding from the React/Vue/Svelte ones:
 *
 * 1. Each property is tracked by itself and a file keeps its object identity
 *    across snapshots. That identity is what lets `<For>` skip re-rendering
 *    rows and what makes fine-grained updates work at all — the entire reason
 *    to use Solid.
 * 2. The subscription is released via `onCleanup` under a reactive owner, and
 *    `stop()` is available outside one.
 *
 * Disposal is exercised through Solid's real `createRoot`, so the test checks
 * framework behaviour rather than our assumption about it.
 *
 * `solid-2.test.ts` runs this file a second time against Solid 2, so keep to
 * what both versions have. `createEffect` takes a second function in Solid 2.
 */

import { createEffect, createRoot } from "solid-js";
import { describe, expect, it, vi } from "bun:test";
import type { UploadClientConfig } from "../core/upload";
import { createUploadRoute } from "../solid";

function makeFile(name = "photo.jpg", size = 1000, type = "image/jpeg"): File {
  return new File([new Uint8Array(size)], name, { type });
}

function createFetcher(
  over: { presign?: unknown } = {},
): NonNullable<UploadClientConfig["fetcher"]> {
  return vi.fn(async (input: RequestInfo) => {
    const url = String(input);
    const payload = url.includes("action=presign")
      ? (over.presign ?? {
          success: true,
          results: [
            {
              success: true,
              presignedUrl: "https://bucket.s3.amazonaws.com/signed",
              key: "uploads/photo.jpg",
              requiredHeaders: { "Content-Type": "image/jpeg" },
            },
          ],
        })
      : {
          success: true,
          results: [
            {
              success: true,
              key: "uploads/photo.jpg",
              url: "https://cdn.example.com/uploads/photo.jpg",
            },
          ],
        };

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
}

const noopTransport = async () => {};

function build(over: Partial<UploadClientConfig> = {}) {
  return createUploadRoute("imageUpload", {
    endpoint: "/api/upload",
    fetcher: createFetcher(),
    transport: noopTransport,
    ...over,
  });
}

/** Runs `read` now and whenever something it read changes, in Solid 1 and 2. */
function watch(read: () => unknown) {
  createEffect(read, () => {});
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("Solid binding — shape", () => {
  it("returns a [state, actions] tuple, matching createStore's convention", () => {
    const [state, actions] = build();

    expect(state).toBeTypeOf("object");
    expect(actions.uploadFiles).toBeTypeOf("function");
    expect(actions.cancel).toBeTypeOf("function");
    expect(actions.cancelAll).toBeTypeOf("function");
    expect(actions.reset).toBeTypeOf("function");
    expect(actions.stop).toBeTypeOf("function");
  });

  it("exposes state as plain property access, not accessor calls", () => {
    // Solid stores read as `state.progress`, never `state.progress()`.
    const [state] = build();

    expect(state.files).toEqual([]);
    expect(state.isUploading).toBe(false);
    expect(state.progress).toBe(0);
    expect(state.uploadSpeed).toBe(0);
    expect(state.eta).toBe(0);
  });
});

describe("Solid binding — fine-grained reactivity", () => {
  it("keeps a file's object while it changes, and tells only its readers", async () => {
    // Without this every progress event would replace every file, and <For>
    // would rebuild the whole list.
    let report!: (loaded: number, total: number) => void;
    let finish!: () => void;
    const started = Promise.withResolvers<void>();
    const transport = ({ onProgress }: any) => {
      report = onProgress;
      started.resolve();
      return new Promise<void>((resolve) => (finish = resolve));
    };

    await createRoot(async (dispose) => {
      const [state, actions] = build({ transport });
      const listRuns: number[] = [];
      const progress: number[] = [];
      const names: string[] = [];
      watch(() => listRuns.push(state.files.length));
      watch(() => progress.push(state.files[0]?.progress ?? -1));
      watch(() => names.push(state.files[0]?.name ?? ""));

      const done = actions.uploadFiles([makeFile()]);
      await started.promise;
      await settle();

      const file = state.files[0];
      const listRunsBefore = listRuns.length;
      report(250, 1000);
      await settle();
      report(750, 1000);
      await settle();

      expect(state.files[0]).toBe(file);
      expect(file.progress).toBe(75);
      expect(progress).toContain(25);
      expect(progress).toContain(75);
      expect(listRuns).toHaveLength(listRunsBefore);
      expect(names).toEqual(["", "photo.jpg"]);

      finish();
      await done;
      dispose();
    });
  });

  it("tracks a property a file gains later", async () => {
    await createRoot(async (dispose) => {
      const [state, actions] = build();
      const urls: (string | undefined)[] = [];
      const copies: object[] = [];
      watch(() => urls.push(state.files[0]?.url));
      watch(() => copies.push({ ...state.files[0] }));

      await actions.uploadFiles([makeFile()]);
      // Current at once, without waiting for Solid 2 to apply its writes.
      expect(state.files[0].status).toBe("success");
      await settle();

      expect(urls.at(-1)).toBe("https://cdn.example.com/uploads/photo.jpg");
      expect(copies.at(-1)).toHaveProperty("url", urls.at(-1));
      dispose();
    });
  });

  it("is read-only", () => {
    const [state] = build();
    expect(() => {
      (state as any).progress = 50;
    }).toThrow(TypeError);
  });
});

describe("Solid binding — behaviour", () => {
  it("targets the configured route and endpoint", async () => {
    const fetcher = createFetcher();
    const [, actions] = createUploadRoute("documentUpload", {
      endpoint: "/custom/upload",
      fetcher,
      transport: noopTransport,
    });

    await actions.uploadFiles([makeFile()]);

    expect(String((fetcher as any).mock.calls[0][0])).toContain(
      "/custom/upload?route=documentUpload&action=presign",
    );
  });

  it("surfaces server errors in state", async () => {
    const [state, actions] = build({
      fetcher: createFetcher({
        presign: { success: false, error: "Unauthorized" },
      }),
    });

    await actions.uploadFiles([makeFile()]);

    expect(state.files[0].status).toBe("error");
    expect(state.files[0].error).toBe("Unauthorized");
  });

  it("reset returns state to idle", async () => {
    const [state, actions] = build();

    await actions.uploadFiles([makeFile()]);
    expect(state.files).toHaveLength(1);

    actions.reset();

    expect(state.files).toEqual([]);
    expect(state.progress).toBe(0);
  });

  it("forwards client metadata", async () => {
    const fetcher = createFetcher();
    const [, actions] = build({ fetcher });

    await actions.uploadFiles([makeFile()], { albumId: "abc" });

    const presign = (fetcher as any).mock.calls.find((c: any[]) =>
      String(c[0]).includes("action=presign"),
    );
    expect(JSON.parse(presign[1].body).metadata).toEqual({ albumId: "abc" });
  });
});

describe("Solid binding — lifecycle", () => {
  it("releases the subscription when its owner is disposed", async () => {
    let handle!: ReturnType<typeof build>;

    createRoot((dispose) => {
      handle = build();
      dispose();
    });

    const [state, actions] = handle;
    const before = state.files.length;

    await actions.uploadFiles([makeFile()]);

    // The engine ran, but the disposed owner no longer syncs into the store.
    expect(state.files.length).toBe(before);
  });

  it("works outside a reactive owner, with stop() as the escape hatch", async () => {
    const [state, actions] = build();

    await actions.uploadFiles([makeFile()]);
    expect(state.files).toHaveLength(1);

    expect(() => actions.stop()).not.toThrow();
  });
});
