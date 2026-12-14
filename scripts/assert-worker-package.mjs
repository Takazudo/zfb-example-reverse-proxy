import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const artifact = ".cloudflare/output/v1/workers/default";
const worker = JSON.parse(await readFile(join(artifact, "worker.config.json"), "utf8"));
assert.equal(worker.name, "zfb-example-reverse-proxy");
assert.equal(worker.env.ASSETS.type, "assets");
assert.deepEqual(worker.assets.runWorkerFirst, ["/proxy/*"]);
assert.equal(worker.env.PROXY_ORIGIN.value, "https://httpbingo.org");
assert.ok(worker.manifest?.mainModule);
const publicFiles = await readdir(join(artifact, "assets"), { recursive: true });
assert.ok(publicFiles.includes("index.html"));
for (const privateFile of ["_worker.js", "_zfb_inner.mjs", ".zfb-cloudflare-modules.json"]) {
  assert.ok(!publicFiles.some(path => path === privateFile || path.endsWith("/" + privateFile)));
}
assert.ok(!publicFiles.includes(worker.manifest.mainModule));
