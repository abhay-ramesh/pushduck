/**
 * @fileoverview The `upload.routeName()` client every framework shares.
 *
 * It answers any property name with a route, so it must know which names are
 * not routes: the ones JavaScript reads from every object by itself.
 */

import { inspect } from "node:util";
import { describe, expect, it, vi } from "bun:test";
import { createUploadClient as react } from "../client";
import { createClientProxy } from "../core/upload";
import { createUploadClient as reactNative } from "../react-native";
import { createUploadClient as solid } from "../solid";
import { createUploadClient as svelte } from "../svelte";
import { createUploadClient as vue } from "../vue";

const endpoint = "/api/upload";

describe.each([
  ["react", react],
  ["react-native", reactNative],
  ["vue", vue],
  ["svelte", svelte],
  ["solid", solid],
] as const)("%s client", (_name, createUploadClient) => {
  const upload: any = (createUploadClient as any)({ endpoint });

  it("answers a route name with a factory", () => {
    expect(upload.imageUpload).toBeFunction();
    expect("imageUpload" in upload).toBe(true);
  });

  it("can be awaited", async () => {
    const settled = await Promise.race([
      Promise.resolve(upload).then(() => "settled"),
      new Promise((resolve) => setTimeout(resolve, 200, "hung")),
    ]);
    expect(settled).toBe("settled");
  });

  it("can be printed and serialized", () => {
    expect(`${upload}`).toBe("[object Object]");
    expect(JSON.stringify({ upload })).toBe('{"upload":{}}');
    expect(() => inspect(upload)).not.toThrow();
    expect(Symbol.iterator in upload).toBe(false);
  });
});

describe("createClientProxy options", () => {
  const optionsFor = (config: any, routeOptions?: any) => {
    const factory = vi.fn((route: string, options: any) => ({
      route,
      options,
    }));
    return createClientProxy<any>(config, factory).photo(routeOptions);
  };

  it("lets the route win over the defaults, and those over the client", () => {
    const { route, options } = optionsFor(
      { endpoint: "/client", now: 1, defaultOptions: { now: 2, multipart: 2 } },
      { multipart: 3 },
    );
    expect(route).toBe("photo");
    expect(options).toMatchObject({
      endpoint: "/client",
      now: 2,
      multipart: 3,
    });
  });

  it("keeps the endpoint and fetcher when a route leaves them undefined", () => {
    const fetcher = vi.fn();
    const { options } = optionsFor(
      { endpoint: "/client", fetcher },
      { endpoint: undefined, fetcher: undefined },
    );
    expect(options).toMatchObject({ endpoint: "/client", fetcher });
  });
});
