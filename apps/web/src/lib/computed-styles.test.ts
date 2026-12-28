import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { json } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

const src = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = ["styles/tokens.css", "styles.css", "styles/motion.css", "styles/connect.css", "styles/composer.css"].map((file) => readFileSync(join(src, file), "utf8")).join("\n");

async function computedInChrome(tag: "div" | "button", styleNames: string[], readInPage: string, ...flags: string[]): Promise<Record<string, Record<string, string>>> {
  const page = `<!doctype html><style>${css}</style><body><script>
    const read = () => {
      const found = {};
      for (const name of ${JSON.stringify(styleNames)}) {
        const element = document.body.appendChild(document.createElement("${tag}"));
        element.className = name; element.textContent = "x"; element.focus();
        const style = getComputedStyle(element); found[name] = ${readInPage};
      }
      fetch("/", { method: "POST", body: JSON.stringify(found) });
    };
    if (document.hasFocus()) read(); else addEventListener("focus", read, { once: true });
  </script>`;
  const answer = Promise.withResolvers<Record<string, Record<string, string>>>();
  const server = createServer((request, response) => {
    if (request.method === "POST") void json(request).then((found) => answer.resolve(found as Record<string, Record<string, string>>), answer.reject);
    response.setHeader("content-type", "text/html").end(page);
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  const folder = mkdtempSync(join(tmpdir(), "tako-styles-"));
  const chrome = spawn("google-chrome", ["--headless", "--no-sandbox", "--disable-gpu", "--use-mock-keychain", "--password-store=basic", "--remote-debugging-port=0", `--user-data-dir=${folder}`, ...flags, `http://127.0.0.1:${(server.address() as AddressInfo).port}/`], { stdio: "ignore" });
  const left = once(chrome, "exit").then(([code]) => answer.reject(new Error(`Chrome left with ${code} before the page answered`)), answer.reject);
  try {
    return await answer.promise;
  } finally {
    chrome.kill();
    await left;
    server.closeAllConnections();
    server.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  }
}

it("fades Connect an AI in and out under reduced motion, without moving anything", async () => {
  const style = await computedInChrome("div", ["connect-stage-in", "connect-check-in", "connect-label-in", "connect-stage-out", "connect-reveal"],
    "{ animation: style.animationName + ' ' + style.animationDuration, transition: style.transitionProperty + ' ' + style.transitionDuration }", "--force-prefers-reduced-motion");
  const fadeIn = { animation: "tako-fade-in 0.2s" };
  expect(style).toMatchObject({
    "connect-stage-in": fadeIn, "connect-check-in": fadeIn, "connect-label-in": fadeIn,
    "connect-stage-out": { animation: "tako-fade-out 0.14s" }, "connect-reveal": { transition: "opacity 0.2s" },
  });
}, 60_000);

it("keeps the message box's button fades under reduced motion", async () => {
  const style = await computedInChrome("div", ["composer-glyph-out", "dictation-pill"],
    "{ animation: style.animationName + ' ' + style.animationDuration }", "--force-prefers-reduced-motion");
  expect(style).toEqual({
    "composer-glyph-out": { animation: "composer-glyph-fade-out 0.2s" },
    "dictation-pill": { animation: "composer-glyph-fade 0.18s" },
  });
}, 60_000);

it.each(["table-action", "turn-now-toggle"])("leaves a focused %s the outline that high contrast mode draws", async (name) => {
  const style = await computedInChrome("button", [name], "{ focused: String(element.matches(':focus-visible')), outline: style.outlineStyle }");
  expect(style[name]).toEqual({ focused: "true", outline: "auto" });
}, 60_000);
