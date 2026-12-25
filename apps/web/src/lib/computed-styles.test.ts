// The stylesheets as Chrome itself computes them, for what a test page cannot tell: which rule wins under reduced
// motion, and whether a focused control still has the outline Windows high contrast draws.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

const src = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = ["styles.css", "styles/connect.css"].map((file) => readFileSync(join(src, file), "utf8")).join("\n");

/** What `read` (run in the page, once per element with a class) returns, by class. */
function computed(body: string, read: string, ...flags: string[]): Record<string, Record<string, string>> {
  const folder = mkdtempSync(join(tmpdir(), "tako-styles-"));
  try {
    const page = join(folder, "page.html");
    writeFileSync(page, `<!doctype html><style>${css}</style><body>${body}<script>
      const found = {};
      for (const element of document.querySelectorAll("body [class]")) { element.focus(); const style = getComputedStyle(element); found[element.className] = ${read}; }
      document.body.innerHTML = "<pre></pre>"; document.querySelector("pre").textContent = JSON.stringify(found);
    </script>`);
    const html = execFileSync("google-chrome", ["--headless", "--no-sandbox", "--disable-gpu", `--user-data-dir=${join(folder, "profile")}`, ...flags, "--dump-dom", `file://${page}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return JSON.parse(/<pre>(.*)<\/pre>/s.exec(html)![1]!);
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

it("fades Connect an AI in and out under reduced motion, without moving anything", () => {
  const style = computed(["connect-stage-in", "connect-check-in", "connect-label-in", "connect-stage-out", "connect-reveal"].map((name) => `<div class="${name}"></div>`).join(""),
    "{ animation: style.animationName + ' ' + style.animationDuration, transition: style.transitionProperty + ' ' + style.transitionDuration }", "--force-prefers-reduced-motion");
  const fadeIn = { animation: "tako-fade-in 0.2s" };
  expect(style).toMatchObject({
    "connect-stage-in": fadeIn, "connect-check-in": fadeIn, "connect-label-in": fadeIn,
    "connect-stage-out": { animation: "tako-fade-out 0.14s" }, "connect-reveal": { transition: "opacity 0.2s" },
  });
}, 60_000);

it.each(["table-action", "turn-now-toggle"])("leaves a focused %s the outline that high contrast mode draws", (name) => {
  const style = computed(`<button class="${name}">x</button>`, "{ focused: String(element.matches(':focus-visible')), outline: style.outlineStyle }");
  expect(style[name]).toEqual({ focused: "true", outline: "auto" });
}, 60_000);
