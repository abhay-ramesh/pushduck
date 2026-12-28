/**
 * The built package, on Node.
 *
 * The main suite runs on Bun, against source. Most consumers run Node and
 * install `dist/`, so this imports the package by name, the way they do:
 * Node's own resolver, module formats, HTTP server and WebCrypto.
 *
 * Runs on every supported Node version in CI: `node --test`, plain
 * JavaScript, no dependencies beyond the frameworks being mounted.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { after, describe, it } from "node:test";
import express from "express";
import Fastify from "fastify";
import { toExpressHandler } from "pushduck/adapters/express";
import { toFastifyHandler } from "pushduck/adapters/fastify";
import { createUploadConfig } from "pushduck/server";

const require = createRequire(import.meta.url);
const { exports } = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);

describe("every entry point", () => {
  for (const subpath of Object.keys(exports)) {
    if (subpath === "./package.json") continue;
    const name = `pushduck${subpath.slice(1)}`;

    it(`${name} loads through import and require, with the same exports`, async () => {
      const esm = Object.keys(await import(name)).sort();
      const cjs = Object.keys(require(name))
        .filter((key) => key !== "__esModule")
        .sort();
      assert.ok(esm.length > 0, "exports nothing");
      assert.deepEqual(
        esm.filter((key) => key !== "default" && key !== "module.exports"),
        cjs.filter((key) => key !== "default"),
      );
    });
  }
});

describe("signing an upload over HTTP", () => {
  const { upload } = createUploadConfig()
    .provider("aws", {
      bucket: "test-bucket",
      region: "us-east-1",
      accessKeyId: "test-key",
      secretAccessKey: "test-secret",
    })
    .build();
  const router = upload.createRouter({
    avatar: upload.image().maxFileSize("1MB"),
  });

  const closers = [];
  after(() => Promise.all(closers.map((close) => close())));

  async function presign(origin, file) {
    const response = await fetch(
      `${origin}/api/upload?route=avatar&action=presign`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: [file] }),
      },
    );
    return { status: response.status, body: await response.json() };
  }

  async function assertSigns(origin) {
    const ok = await presign(origin, {
      name: "a.png",
      size: 1000,
      type: "image/png",
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const url = new URL(ok.body.results[0].presignedUrl);
    assert.equal(url.host, "test-bucket.s3.us-east-1.amazonaws.com");
    assert.match(url.searchParams.get("X-Amz-Signature"), /^[0-9a-f]{64}$/);

    const refused = await presign(origin, {
      name: "a.png",
      size: 5_000_000,
      type: "image/png",
    });
    assert.ok(
      !JSON.stringify(refused.body).includes("X-Amz-Signature"),
      "an oversized file was signed",
    );
  }

  function listen(server) {
    return new Promise((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        closers.push(() => new Promise((done) => server.close(done)));
        resolve(`http://127.0.0.1:${server.address().port}`);
      });
    });
  }

  it("works through Express", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/upload", toExpressHandler(router.handlers));
    await assertSigns(await listen(createServer(app)));
  });

  it("works through Fastify", async () => {
    const app = Fastify();
    app.all("/api/upload", toFastifyHandler(router.handlers));
    const origin = await app.listen({ port: 0, host: "127.0.0.1" });
    closers.push(() => app.close());
    await assertSigns(origin);
  });
});
