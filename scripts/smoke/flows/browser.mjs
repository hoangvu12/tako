// A headless Chrome for the flow smokes: its own throwaway profile, mock keychain, never a window. Driven over the
// DevTools protocol like the smoke app. Used where the app hands the person to the browser (the account website).
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { connectCdp, until } from "../app.mjs";

const CANDIDATES = [
  process.env.TAKO_SMOKE_CHROME,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
].filter(Boolean);

export function chromeBinary() {
  const found = CANDIDATES.find((file) => existsSync(file));
  if (!found) throw new Error("no Chrome or Chromium found (set TAKO_SMOKE_CHROME)");
  return found;
}

export async function launchBrowser({ width, height }) {
  const profile = mkdtempSync(join(process.env.TMPDIR || "/tmp", "tako-flow-chrome-"));
  const child = spawn(chromeBinary(), [
    "--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--use-mock-keychain", "--password-store=basic",
    "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", `--window-size=${width},${height}`, "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"], detached: true });
  let output = "";
  child.stderr.on("data", (chunk) => { output += chunk; });
  const kill = () => { try { process.kill(-child.pid, "SIGKILL"); } catch {} };
  process.once("exit", kill);
  const port = await until(() => /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(output)?.[1], { timeout: 30_000, what: "headless Chrome" });
  const page = await until(async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page"), { what: "a Chrome page" });
  const cdp = connectCdp(page.webSocketDebuggerUrl, "browser devtools");
  await cdp.ready;
  await cdp.send("Page.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  return {
    send: cdp.send,
    evaluate: cdp.evaluate,
    async goto(url) { await cdp.send("Page.navigate", { url }); await until(() => cdp.evaluate("document.readyState === 'complete'"), { what: `${new URL(url).origin} to load` }); },
    async close() { cdp.close(); kill(); rmSync(profile, { recursive: true, force: true }); },
  };
}
