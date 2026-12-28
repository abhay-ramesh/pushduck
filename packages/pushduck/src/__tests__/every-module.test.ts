/**
 * @fileoverview Loads every source file, so the coverage report lists them all.
 *
 * Bun's report only has files some test imported. A file nobody tests was not
 * shown as 0% but left out, which hid the whole client half of the package
 * (#210). Loading each one here makes an untested file visible.
 */

import { Glob } from "bun";
import { expect, it } from "bun:test";
import { join } from "node:path";

const src = join(import.meta.dir, "..");

const modules = [...new Glob("**/*.ts").scanSync(src)].filter(
  (file) => !file.startsWith("__tests__/") && !file.endsWith(".d.ts"),
);

it.each(modules)("%s loads", async (file) => {
  expect(await import(join(src, file))).toBeDefined();
});
