/**
 * @fileoverview pushduck - SolidJS client
 *
 * A SolidJS binding over the framework-agnostic engine in `pushduck/core`.
 * Upload semantics are identical to the React, React Native, Vue, and Svelte
 * clients — it is the same engine underneath.
 *
 * ## Why the shape differs from the other bindings
 *
 * Solid does not re-render components; it updates the exact DOM nodes that read
 * a changed value. Handing back plain values (React's shape) or refs (Vue's)
 * would throw that away. Instead this returns Solid's own idiom:
 *
 * - a **store-like object** for state, where each property is tracked by itself,
 *   so changing one file's progress touches only the nodes bound to that file,
 *   not the list
 * - a separate **actions** object, so destructuring never breaks reactivity
 *
 * That is the `[state, actions]` tuple convention used by `createStore` itself
 * and by the Solid Primitives collection.
 *
 * It is not a Solid store itself: Solid 2 moved and changed that API. Signals
 * are the same in Solid 1 and 2, so one build works with both.
 *
 * @example SolidStart component
 * ```tsx
 * import { createUploadRoute } from "pushduck/solid";
 * import { For, Show } from "solid-js";
 * import type { AppRouter } from "~/lib/upload";
 *
 * export default function Uploader() {
 *   const [upload, { uploadFiles, cancel }] = createUploadRoute<AppRouter>(
 *     "imageUpload",
 *     { endpoint: "/api/upload" }
 *   );
 *
 *   return (
 *     <>
 *       <input
 *         type="file"
 *         multiple
 *         disabled={upload.isUploading}
 *         onChange={(e) => uploadFiles([...(e.currentTarget.files ?? [])])}
 *       />
 *
 *       <progress value={upload.progress} max="100" />
 *
 *       <For each={upload.files}>
 *         {(file) => (
 *           <div>
 *             {file.name} — {file.status} ({file.progress}%)
 *             <Show when={file.status === "uploading"}>
 *               <button onClick={() => cancel(file.id)}>Cancel</button>
 *             </Show>
 *           </div>
 *         )}
 *       </For>
 *     </>
 *   );
 * }
 * ```
 *
 * @example Passing client metadata
 * ```typescript
 * await uploadFiles(files, { albumId: album().id, visibility: "private" });
 * ```
 */

import { createSignal, getOwner, onCleanup } from "solid-js";
import {
  createUploadEngine,
  formatETA,
  formatUploadSpeed,
  createClientProxy,
  settleUpload,
  type UploadClientConfig,
  type UploadClientProxyConfig,
  type UploadFilesResult,
  type UploadEngineState,
} from "./core/upload";
import type { RouteNames, UploadRouter, UploadInput } from "./types";

/**
 * Imperative controls returned alongside the reactive store.
 *
 * Kept separate from state so they can be destructured freely — pulling a
 * function off an object is safe; pulling a value off the state is not.
 */
export interface SolidUploadActions {
  /**
   * Uploads files, resolving when the batch settles.
   *
   * @param files - `File` objects from an `<input type="file">`
   * @param metadata - Optional client context forwarded to server middleware.
   *   **Untrusted** — validate it in middleware before use.
   */
  uploadFiles: (files: UploadInput[], metadata?: unknown) => Promise<void>;
  /**
   * Uploads files and resolves with the results, rejecting on batch failure.
   *
   * Use as a `mutationFn` for TanStack Query, SWR, or any async-state library.
   * It drives the same engine as this binding, so the reactive state above
   * stays live during the upload — you get promise semantics *and* per-file
   * progress from one call.
   *
   * @throws {UploadBatchError} If the batch could not run at all.
   */
  uploadFilesAsync(
    files: UploadInput[],
    metadata?: unknown,
  ): Promise<UploadFilesResult>;

  /** Aborts one in-flight file. */
  cancel: (fileId: string) => void;
  /** Aborts every in-flight file. */
  cancelAll: () => void;
  /** Aborts everything and clears state. */
  reset: () => void;
  /**
   * Releases the engine subscription.
   *
   * Called automatically via `onCleanup` when created under a reactive owner.
   * Only needed manually outside one — a module-level singleton, say.
   */
  stop: () => void;
}

/** An object whose properties can each be tracked, and the way to change it. */
interface Tracked<T extends object> {
  /** Reads like a plain object. Writing to it throws. */
  view: T;
  /**
   * Takes on `next` and returns what must be notified. The caller does that
   * once every object is up to date, so no effect sees half a snapshot.
   */
  write: (next: T) => (() => void)[];
}

const SIGNAL_OPTIONS = {
  equals: false as const,
  // Solid 2 refuses a write made while a component or effect is running, which
  // is where an app may well call `uploadFiles`. Solid 1 ignores this.
  ownedWrite: true,
};

function createTracked<T extends object>(initial: T): Tracked<T> {
  const current = { ...initial };
  /** One signal per property that was read; it says "changed", not to what. */
  const signals = new Map<PropertyKey, [() => unknown, () => void]>();
  /** Stands for the set of keys, which `{ ...file }` depends on. */
  const KEYS = Symbol("keys");

  const track = (key: PropertyKey) => {
    let signal = signals.get(key);
    if (!signal) {
      const [read, write] = createSignal(undefined, SIGNAL_OPTIONS);
      signal = [read, () => write(undefined)];
      signals.set(key, signal);
    }
    signal[0]();
  };

  return {
    view: new Proxy(current, {
      get(target, key) {
        if (typeof key === "string") track(key);
        // Read from the object, not the signal: Solid 2 applies signal writes
        // later, and `await uploadFiles()` must be followed by current state.
        return Reflect.get(target, key);
      },
      has(target, key) {
        track(KEYS);
        return Reflect.has(target, key);
      },
      ownKeys(target) {
        track(KEYS);
        return Reflect.ownKeys(target);
      },
      set: () => false,
      defineProperty: () => false,
      deleteProperty: () => false,
    }),
    write(next) {
      const changed: PropertyKey[] = [];
      let keysChanged = false;

      for (const key of new Set([
        ...Object.keys(current),
        ...Object.keys(next),
      ]) as Set<keyof T>) {
        if (key in current !== key in next) keysChanged = true;
        if (!isSame(current[key], next[key])) changed.push(key);
        if (key in next) current[key] = next[key];
        else delete current[key];
      }

      if (keysChanged) changed.push(KEYS);
      return changed.flatMap((key) => signals.get(key)?.[1] ?? []);
    },
  };
}

/** Lists are rebuilt for every snapshot, so they are compared by content. */
function isSame(a: unknown, b: unknown): boolean {
  if (!Array.isArray(a) || !Array.isArray(b)) return Object.is(a, b);
  return a.length === b.length && a.every((item, i) => Object.is(item, b[i]));
}

/**
 * The engine's state with each property tracked, down to each file's.
 *
 * A file keeps its object for as long as it is in the list, which is what lets
 * `<For>` leave its row alone while the progress inside it changes.
 */
function createTrackedState(initial: UploadEngineState) {
  type File = UploadEngineState["files"][number];
  let files = new Map<string, Tracked<File>>();
  let notify: (() => void)[] = [];

  const withTrackedFiles = (snapshot: UploadEngineState) => {
    const next = new Map<string, Tracked<File>>();
    for (const file of snapshot.files) {
      const known = files.get(file.id);
      if (known) notify.push(...known.write(file));
      next.set(file.id, known ?? createTracked(file));
    }
    files = next;
    return { ...snapshot, files: [...next.values()].map(({ view }) => view) };
  };

  const state = createTracked(withTrackedFiles(initial));

  return {
    view: state.view,
    write(snapshot: UploadEngineState) {
      notify = [];
      notify.push(...state.write(withTrackedFiles(snapshot)));
      for (const changed of notify) changed();
    },
  };
}

/**
 * Solid primitive for type-safe file uploads.
 *
 * @template TRouter - Server router type, for route-name autocompletion
 * @param routeName - Route as defined in your server router
 * @param config - Endpoint and lifecycle callbacks
 * @returns A `[state, actions]` tuple, matching Solid's `createStore` convention
 *
 * @example
 * ```typescript
 * const [upload, { uploadFiles }] = createUploadRoute<AppRouter>("imageUpload", {
 *   endpoint: "/api/upload",
 * });
 *
 * // `upload.progress` is fine-grained: only nodes reading it update.
 * ```
 */
export function createUploadRoute<TRouter extends UploadRouter<any>>(
  routeName: RouteNames<TRouter>,
  config?: UploadClientConfig,
): [UploadEngineState, SolidUploadActions];

export function createUploadRoute(
  routeName: string,
  config?: UploadClientConfig,
): [UploadEngineState, SolidUploadActions];

export function createUploadRoute<TRouter extends UploadRouter<any>>(
  routeName: RouteNames<TRouter> | string,
  config: UploadClientConfig = {},
): [UploadEngineState, SolidUploadActions] {
  const engine = createUploadEngine<TRouter>({
    route: String(routeName) as RouteNames<TRouter> & string,
    ...config,
  });

  const state = createTrackedState(engine.getSnapshot());
  const stop = engine.subscribe(() => state.write(engine.getSnapshot()));

  // Auto-teardown under a reactive owner (component or createRoot). Outside
  // one, `getOwner()` is null and calling onCleanup would warn and no-op, so
  // the caller owns `stop()`.
  if (getOwner()) onCleanup(stop);

  return [
    state.view,
    {
      uploadFiles: (files, metadata) => engine.upload(files, metadata),
      uploadFilesAsync: (files, metadata) =>
        settleUpload(engine, files, { metadata }),
      cancel: engine.cancel,
      cancelAll: engine.cancelAll,
      reset: engine.reset,
      stop,
    },
  ];
}

/**
 * Type-safe client with one property per route.
 *
 * Identical in shape to the React, Svelte, and Solid clients — each returns its
 * own framework's binding when a route is called, so `upload.imageUpload()`
 * means the same thing everywhere.
 *
 * @example
 * ```typescript
 * const upload = createUploadClient<AppRouter>({ endpoint: "/api/upload" });
 * const { uploadFiles, files, progress } = upload.imageUpload();
 * ```
 */
export function createUploadClient<TRouter extends UploadRouter<any>>(
  config: UploadClientProxyConfig,
): Record<
  RouteNames<TRouter> & string,
  (options?: UploadClientConfig) => [UploadEngineState, SolidUploadActions]
> {
  return createClientProxy(config, createUploadRoute as never);
}

/**
 * Promise-based upload functions, re-exported for convenience.
 *
 * Framework-free: use them when an async-state library (TanStack Query, SWR)
 * should own loading and error state. Identical across every pushduck entry
 * point, so switching frameworks never changes this import.
 */
export {
  uploadFile,
  uploadFiles,
  UploadBatchError,
} from "./core/upload/upload-files";
export type {
  UploadFileOptions,
  UploadFilesOptions,
  UploadFilesResult,
} from "./core/upload/upload-files";

export { formatETA, formatUploadSpeed };

export type { UploadEngineState } from "./core/upload";
export type {
  FileMetadata,
  UploadedFile,
  UploadInput,
  UploadRouteConfig,
} from "./types";

/**
 * The error type every pushduck failure uses.
 *
 * Built on HTTP status codes and RFC 9457 rather than any framework's error
 * convention — map `code`/`status` to your ecosystem's shape in your own code.
 */
export { isUploadError, UPLOAD_ERROR_CODES, UploadError } from "./core/errors";
export type { UploadErrorCode } from "./core/errors";

// Old names, all deprecated.
export type { S3FileMetadata, S3UploadedFile } from "./legacy-names";
