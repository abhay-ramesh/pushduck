/**
 * @fileoverview The Solid binding's tests, run again on Solid 2.
 *
 * In a process of its own, because one process can only have one `solid-js`.
 */

import { expect, it } from "bun:test";
import { version } from "solid-js-2/package.json";

it("passes the Solid binding tests on Solid 2", async () => {
  expect(version).toStartWith("2.");

  const run = Bun.spawn(
    [
      process.execPath,
      "test",
      "--conditions=browser",
      "--conditions=development",
      `--preload=${import.meta.dir}/fixtures/use-solid-2.ts`,
      `${import.meta.dir}/solid-binding.test.ts`,
    ],
    { cwd: `${import.meta.dir}/../..`, stderr: "pipe", stdout: "pipe" },
  );
  const output = await new Response(run.stderr).text();

  expect(await run.exited, output).toBe(0);
}, 30_000);
