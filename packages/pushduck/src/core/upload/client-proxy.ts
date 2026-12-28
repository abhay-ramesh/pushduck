/**
 * @fileoverview Framework-agnostic property-based client.
 *
 * `createUploadClient<AppRouter>({ endpoint })` returns an object with one
 * property per route, so route names autocomplete from the server router:
 *
 * ```typescript
 * const upload = createUploadClient<AppRouter>({ endpoint: "/api/upload" });
 * const { uploadFiles, files } = upload.imageUpload();
 * ```
 *
 * The Proxy itself has nothing framework-specific in it — it only forwards a
 * route name and merged config to a factory. Sharing it means React, Vue,
 * Svelte, and Solid expose the identical `upload.routeName()` surface with one
 * implementation, rather than four Proxies that drift apart.
 */

import type { UploadClientConfig } from "./engine";

/**
 * Configuration for {@link createClientProxy}.
 *
 * Mirrors the per-route config, plus `defaultOptions` applied to every route.
 */
export interface UploadClientProxyConfig extends UploadClientConfig {
  /** Base URL of your upload route handler. */
  endpoint: string;
  /** Defaults merged into every route's options; per-route values win. */
  defaultOptions?: UploadClientConfig;
}

/**
 * Whether JavaScript itself reads this name from any object it is handed.
 *
 * `await upload` looks for `then`, `JSON.stringify(upload)` for `toJSON`, and
 * `${upload}` for `toString`. Answering those with a route would start a hook
 * outside a component, or never settle the `await`. Symbols, which printing and
 * devtools read, are never route names either.
 */
function isLanguageHook(name: string | symbol): boolean {
  return (
    typeof name === "symbol" ||
    name === "then" ||
    name === "toJSON" ||
    name in Object.prototype
  );
}

/**
 * Builds a property-per-route client around a binding's route factory.
 *
 * @param config - Endpoint and shared defaults
 * @param factory - The binding's route entry point — `useUploadRoute` for
 *   React and Vue, `createUploadRoute` for Svelte and Solid. The options it is
 *   given are the client's, then `defaultOptions`, then the route's own; every
 *   key is passed on, so a new engine option works here the day it is added
 *
 * @internal
 */
export function createClientProxy<TClient>(
  config: UploadClientProxyConfig,
  factory: (route: string, options: UploadClientConfig) => unknown,
): TClient {
  const { endpoint, defaultOptions, ...shared } = config;

  return new Proxy(
    {},
    {
      get(target, prop) {
        if (isLanguageHook(prop)) return Reflect.get(target, prop);

        return (routeOptions: UploadClientConfig = {}) =>
          factory(prop as string, {
            ...shared,
            ...defaultOptions,
            ...routeOptions,
            // Resolved last: a route may override these, but an absent route
            // value must not blank them.
            endpoint:
              routeOptions.endpoint || defaultOptions?.endpoint || endpoint,
            fetcher:
              routeOptions.fetcher || defaultOptions?.fetcher || shared.fetcher,
          });
      },

      has(target, prop) {
        return isLanguageHook(prop) ? Reflect.has(target, prop) : true;
      },

      ownKeys() {
        // Route names live in the type system, not at runtime — the server
        // router is never shipped to the client, so there is nothing to list.
        return [];
      },
    },
  ) as TClient;
}
