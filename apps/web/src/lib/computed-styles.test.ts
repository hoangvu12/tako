import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

const src = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = ["styles.css", "styles/motion.css", "styles/connect.css", "styles/composer.css"].map((file) => readFileSync(join(src, file), "utf8")).join("\n");

function computedInChrome(tag: "div" | "button", styleNames: string[], readInPage: string, ...flags: string[]): Record<string, Record<string, string>> {
  const folder = mkdtempSync(join(tmpdir(), "tako-styles-"));
  try {
    const page = join(folder, "page.html");
    writeFileSync(page, `<!doctype html><style>${css}</style><body><script>
      const found = {};
      for (const name of ${JSON.stringify(styleNames)}) {
        const element = document.body.appendChild(document.createElement("${tag}"));
        element.className = name; element.textContent = "x"; element.focus();
        const style = getComputedStyle(element); found[name] = ${readInPage};
      }
      document.body.innerHTML = "<pre></pre>"; document.querySelector("pre").textContent = JSON.stringify(found);
    </script>`);
    const html = execFileSync("google-chrome", ["--headless", "--no-sandbox", "--disable-gpu", "--use-mock-keychain", "--password-store=basic", `--user-data-dir=${join(folder, "profile")}`, ...flags, "--dump-dom", `file://${page}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return JSON.parse(/<pre>(.*)<\/pre>/s.exec(html)![1]!);
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

it("fades Connect an AI in and out under reduced motion, without moving anything", () => {
  const style = computedInChrome("div", ["connect-stage-in", "connect-check-in", "connect-label-in", "connect-stage-out", "connect-reveal"],
    "{ animation: style.animationName + ' ' + style.animationDuration, transition: style.transitionProperty + ' ' + style.transitionDuration }", "--force-prefers-reduced-motion");
  const fadeIn = { animation: "tako-fade-in 0.2s" };
  expect(style).toMatchObject({
    "connect-stage-in": fadeIn, "connect-check-in": fadeIn, "connect-label-in": fadeIn,
    "connect-stage-out": { animation: "tako-fade-out 0.14s" }, "connect-reveal": { transition: "opacity 0.2s" },
  });
}, 60_000);

it("keeps the message box's button fades under reduced motion", () => {
  const style = computedInChrome("div", ["composer-glyph-out", "composer-mic-in", "composer-mic-out", "dictation-pill"],
    "{ animation: style.animationName + ' ' + style.animationDuration }", "--force-prefers-reduced-motion");
  expect(style).toEqual({
    "composer-glyph-out": { animation: "composer-glyph-fade-out 0.2s" }, "composer-mic-in": { animation: "composer-glyph-fade 0.42s" },
    "composer-mic-out": { animation: "composer-glyph-fade-out 0.15s" }, "dictation-pill": { animation: "composer-glyph-fade 0.18s" },
  });
}, 60_000);

it.each(["table-action", "turn-now-toggle"])("leaves a focused %s the outline that high contrast mode draws", (name) => {
  const style = computedInChrome("button", [name], "{ focused: String(element.matches(':focus-visible')), outline: style.outlineStyle }");
  expect(style[name]).toEqual({ focused: "true", outline: "auto" });
}, 60_000);
