import assert from "node:assert/strict";
import { test } from "node:test";

import { standalonePage } from "./standalone-page.mjs";

test("the page is script-free and carries the caller's content", () => {
  const html = standalonePage({ title: "t", tako: "happy", content: "<h1>hi</h1>" });
  assert.match(html, /<h1>hi<\/h1>/);
  assert.doesNotMatch(html, /<script\b/i);
  assert.doesNotMatch(html, /\b(src|href)="(https?:|data:)/);
  assert.doesNotMatch(html, /url\((?!#|data:font\/woff2;base64,)/, "nothing is fetched");
});

test("the crashed-window page links back to the page that died, escaped", async () => {
  const { windowCrashedPage, RENDERER_CRASHES } = await import("./error-pages.mjs");
  const html = decodeURIComponent(windowCrashedPage('http://127.0.0.1:8799/?a="1"&b=<2>').slice("data:text/html;charset=utf-8,".length));
  assert.match(html, /href="http:\/\/127\.0\.0\.1:8799\/\?a=&#34;1&#34;&#38;b=&#60;2&#62;"/);
  assert.ok(RENDERER_CRASHES.has("crashed") && !RENDERER_CRASHES.has("clean-exit") && !RENDERER_CRASHES.has("killed"));
});
