import { plugin } from "bun";

// Preloaded by solid-2.test.ts: every `solid-js` import gets Solid 2.
plugin({
  name: "solid-2",
  setup(build) {
    build.onResolve({ filter: /^solid-js$/ }, () => ({
      path: Bun.resolveSync("solid-js-2", import.meta.dir),
    }));
  },
});
