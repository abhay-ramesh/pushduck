/**
 * Compiles `.svelte` fixtures for the browser, so `bun test` can mount them.
 *
 * Only the component's own code is generated here. The `browser` condition in
 * the `test` script makes `svelte` itself resolve to its client runtime; with
 * the server one, `mount()` throws.
 */
import { plugin } from "bun";
import { compile } from "svelte/compiler";

plugin({
  name: "svelte",
  setup(build) {
    build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
      const { js } = compile(await Bun.file(path).text(), {
        filename: path,
        generate: "client",
        dev: true,
      });
      return { contents: js.code, loader: "js" };
    });
  },
});
