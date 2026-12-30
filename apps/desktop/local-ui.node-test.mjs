import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { bundleSource } from "./local-ui.mjs";

const CLOUD = "https://me.tako.cloud";

test("the bundle answers like the local server and never outside its folder", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "local-ui-"));
  mkdirSync(path.join(dir, "assets"));
  writeFileSync(path.join(dir, "index.html"), "<p>app</p>");
  writeFileSync(path.join(dir, "rail.html"), "<p>rail</p>");
  writeFileSync(path.join(dir, "assets", "index-1.js"), "1");
  writeFileSync(path.join(dir, "assets", "canvaskit-1.wasm"), "wasm");
  writeFileSync(path.join(dir, "app-icon.svg"), "<svg/>");
  writeFileSync(path.join(path.dirname(dir), "outside.txt"), "secret");
  const source = bundleSource(dir);

  const index = await source.page(`${CLOUD}/chat/1`);
  assert.equal(String(index.body), "<p>app</p>");
  assert.equal(index.headers["content-type"], "text/html");
  assert.equal(index.headers["x-frame-options"], "DENY");
  assert.equal(index.headers["cache-control"], "no-cache");
  assert.equal(String((await source.page(`${CLOUD}/rail`)).body), "<p>rail</p>");

  const script = await source.file(`${CLOUD}/assets/index-1.js?v=2`);
  assert.equal(script.headers["content-type"], "text/javascript");
  assert.match(script.headers["cache-control"], /immutable/);
  assert.equal((await source.file(`${CLOUD}/app-icon.svg`)).headers["content-type"], "image/svg+xml");
  assert.equal((await source.file(`${CLOUD}/assets/canvaskit-1.wasm`)).headers["content-type"], "application/wasm");
  // a file only an older server's own page names is that server's to answer
  assert.equal(await source.file(`${CLOUD}/assets/index-OLD.js`), null);
  assert.equal(await source.file(`${CLOUD}/assets`), null);
  assert.equal(await source.file(`${CLOUD}/%2e%2e/outside.txt`), null);
  assert.equal(await source.file(`${CLOUD}/..%2Foutside.txt`), null);
});

