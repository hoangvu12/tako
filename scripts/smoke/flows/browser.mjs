// A headless Chrome for the flow smokes: its own throwaway profile, mock keychain, never a window. Driven over the
// DevTools protocol like the smoke app. Used where the app hands the person to the browser (the account website).
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { until } from "../app.mjs";
import { BROWSER_SIZE, walkthrough } from "./recorder.mjs";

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

function connect(url) {
  const socket = new WebSocket(url);
  let next = 0;
  const waiting = new Map();
  socket.onmessage = (event) => {
    const message = JSON.parse(String(event.data));
    if (message.id) { waiting.get(message.id)?.(message); waiting.delete(message.id); }
  };
  const ready = new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error("browser devtools socket failed")); });
  const send = (method, params = {}) => new Promise((done, fail) => {
    const id = ++next;
    const timer = setTimeout(() => { waiting.delete(id); fail(new Error(`${method} timed out`)); }, 60_000);
    waiting.set(id, (message) => { clearTimeout(timer); if (message.error) fail(new Error(`${method}: ${message.error.message}`)); else done(message.result); });
    socket.send(JSON.stringify({ id, method, params }));
  });
  return { ready, send, close: () => socket.close() };
}

/** Returns { profile, wsUrl, send, evaluate, goto, close }. */
export async function launchBrowser({ width = BROWSER_SIZE.width, height = BROWSER_SIZE.height } = {}) {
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
  const cdp = connect(page.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send("Page.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  const evaluate = async (expression) => {
    const reply = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description?.split("\n")[0] ?? reply.exceptionDetails.text);
    return reply.result?.value;
  };
  const browser = {
    profile,
    wsUrl: page.webSocketDebuggerUrl,
    send: cdp.send,
    evaluate,
    async goto(url) { await cdp.send("Page.navigate", { url }); await until(() => evaluate("document.readyState === 'complete'"), { what: `${new URL(url).origin} to load` }); },
    async close() { await walkthrough.detachBrowser().catch(() => {}); cdp.close(); kill(); rmSync(profile, { recursive: true, force: true }); },
  };
  walkthrough.attachBrowser(browser);
  return browser;
}
