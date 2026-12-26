// One page of a headless Chrome in a throwaway profile, driven over the DevTools protocol, for the verify-* scripts that
// photograph a Vite preview.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { chromeLaunchEnv } from "../../apps/server/testing/chrome-pipe.ts";
import { waitForExit } from "../../apps/server/testing/cleanup.ts";
import { connect, evaluateWith } from "./chat-gallery/cdp.ts";

export const CHROME_PATH = process.env.TAKO_CDP_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

export interface HeadlessPage {
  send: (method: string, params?: object) => Promise<any>;
  /** The expression's value, awaited when it is a promise. */
  evaluate: (expression: string) => Promise<any>;
  /** Waits until `condition` (an expression) is true, or throws after `timeoutMs`. */
  until: (condition: string, timeoutMs?: number) => Promise<void>;
  /** A PNG of the page, or of `clip` in CSS pixels. */
  capture: (clip?: { x: number; y: number; width: number; height: number }) => Promise<Buffer>;
  /** Calls `listener` with each DevTools event named `method`; returns the unsubscribe. */
  on: (method: string, listener: (params: any) => void) => () => void;
  /** Ends the page and Chrome, and resolves once Chrome has exited (SIGKILL after a grace period). */
  close: () => void | Promise<void>;
}

export interface HeadlessOptions {
  chromePath?: string;
  gpu?: boolean;
  lcdText?: boolean;
  startMs?: number;
  /** How long a request waits for its answer; by default for ever. */
  answerMs?: number | null;
  /** An expression that throws in the page fails `evaluate`; by default its value is undefined. */
  pageErrors?: "ignore" | "throw";
}

/** For a recipe that acts in the page and photographs it: a failed act or a stuck page ends the run. */
export const PHOTO_RECIPE = { lcdText: true, startMs: 10_000, answerMs: 30_000, pageErrors: "throw" } as const satisfies HeadlessOptions;

/** A cold /usr/bin/google-chrome on a GitHub ubuntu-24.04 runner took 4.4 to 12.6 s to write its DevTools port file
 * (December 2026), about 3 s of it failing to reach D-Bus. */
const COLD_START_MS = 45_000;

export async function openHeadlessChrome(profile: string, flags: readonly string[] = [],
  { chromePath = CHROME_PATH, gpu = false, lcdText = false, startMs = COLD_START_MS, answerMs = null, pageErrors = "ignore" }: HeadlessOptions = {}): Promise<HeadlessPage> {
  const chrome = spawn(chromePath, ["--headless=new", ...(gpu ? [] : ["--disable-gpu"]), ...(lcdText ? [] : ["--disable-lcd-text"]), "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", "--password-store=basic",
    `--user-data-dir=${profile}`, "--remote-debugging-port=0", ...flags, "about:blank"], { stdio: ["ignore", "ignore", "pipe"], env: chromeLaunchEnv() });
  let said = "";
  chrome.stderr!.on("data", (chunk) => { said = (said + String(chunk)).slice(-2_000); });
  const started = Date.now();
  let port = "";
  while (!port && chrome.exitCode === null && chrome.signalCode === null && Date.now() - started < startMs) {
    await delay(100);
    try { port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]!.trim(); } catch {}
  }
  chrome.stderr!.removeAllListeners("data");
  chrome.stderr!.resume();
  if (!port) {
    const exit = chrome.exitCode ?? chrome.signalCode ?? "none";
    await waitForExit(chrome, { signal: "SIGTERM" });
    throw new Error(`Chrome did not start in ${Date.now() - started} ms (exit ${exit}): ${said.trim().split("\n").slice(-5).join(" | ")}`);
  }
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as Array<{ type: string; webSocketDebuggerUrl: string }>;
  const cdp = await connect(targets.find((target) => target.type === "page")!.webSocketDebuggerUrl, { answerMs });
  const evaluate = pageErrors === "throw"
    ? (expression: string) => evaluateWith(cdp.request, expression)
    : async (expression: string) => (await cdp.request("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
  return {
    send: cdp.request,
    evaluate,
    async until(condition, timeoutMs = 60_000) {
      const end = Date.now() + timeoutMs;
      while (!(await evaluate(`Boolean(${condition})`).catch(() => false))) {
        if (Date.now() > end) throw new Error(`${condition} never held (${await evaluate("document.querySelector('main')?.textContent?.slice(0, 120) ?? ''").catch(() => "")})`);
        await delay(250);
      }
    },
    async capture(clip) {
      const { data } = await cdp.request("Page.captureScreenshot", { format: "png", ...(clip ? { clip: { ...clip, scale: 1 } } : {}) });
      return Buffer.from(data, "base64");
    },
    on: (method, listener) => cdp.on((name, params) => { if (name === method) listener(params); }),
    close() { cdp.close(); return waitForExit(chrome, { signal: "SIGTERM" }); },
  };
}
