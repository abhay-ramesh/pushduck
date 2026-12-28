// @vitest-environment happy-dom

/**
 * @fileoverview `pushduck/react-native`: picker assets go in as they are, and a
 * relative endpoint, which cannot work on a device, is called out in dev.
 */

import { act, render } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "bun:test";
import { useUploadRoute } from "../react-native";

function renderRoute(options: any) {
  const seen: { current: any } = { current: null };
  function Harness() {
    seen.current = useUploadRoute("avatar", options);
    return null;
  }
  render(<Harness />);
  return seen;
}

describe("picker assets", () => {
  it.each([
    [
      "expo-image-picker",
      {
        uri: "file:///a",
        fileName: "a.jpg",
        mimeType: "image/jpeg",
        fileSize: 3,
      },
    ],
    [
      "expo-document-picker",
      { uri: "file:///a", name: "a.jpg", mimeType: "image/jpeg", size: 3 },
    ],
    [
      "react-native-image-picker",
      { uri: "file:///a", fileName: "a.jpg", type: "image/jpeg", fileSize: 3 },
    ],
  ])("uploads what %s returns, unmapped", async (_picker, asset) => {
    const sent: any[] = [];
    const seen = renderRoute({
      endpoint: "https://api.example/upload",
      blobFetcher: async () => new Response("abc"),
      transport: async () => ({ etag: '"e"' }),
      fetcher: async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        sent.push(body);
        return Response.json({
          success: true,
          results: [
            {
              success: true,
              key: "a.jpg",
              presignedUrl: "https://storage.example/a.jpg",
              url: "https://cdn.example/a.jpg",
            },
          ],
        });
      },
    });

    await act(async () => {
      await seen.current.uploadFiles([asset]);
    });

    expect(sent[0].files).toEqual([
      expect.objectContaining({ name: "a.jpg", type: "image/jpeg", size: 3 }),
    ]);
    expect(seen.current.files[0].status).toBe("success");
  });
});

describe("relative endpoint", () => {
  afterEach(() => {
    delete (globalThis as any).__DEV__;
    vi.restoreAllMocks();
  });

  it.each([
    [true, "/api/upload", 1],
    [true, "https://api.example/upload", 0],
    [false, "/api/upload", 0],
  ])("dev %p, endpoint %p: %p warnings", (dev, endpoint, warnings) => {
    (globalThis as any).__DEV__ = dev;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    renderRoute({ endpoint });
    expect(warn).toHaveBeenCalledTimes(warnings);
  });
});
