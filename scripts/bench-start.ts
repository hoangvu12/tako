#!/usr/bin/env -S node --experimental-strip-types
// How long Tako takes to open, on a disposable fake-engine fixture with the test bots, in headless Chrome. See
// docs/verification/speed.md ("Start time").
//   node --experimental-strip-types scripts/bench-start.ts [--runs 5] [--rtt 300] [--only desktop,phone]
//     [--chrome PATH] [--no-sandbox] [--ui-dist DIR] [--phone-dist DIR] [--delay-static] [--requests] [--json FILE]
// desktop: page navigation -> composer and the chat's last message drawn, and -> every start-up request settled.
// phone: the phone web app (apps/mobile) behind a proxy that adds --rtt ms to every request (default 300), as a
//   relay round trip would: navigation -> chat list drawn, and a notification tap's open -> that chat's messages drawn.
//   The phone page in a browser has no relay pairing, so this is the phone web app with added network delay, not the
//   relay itself. A tap is the chat the app remembers for a reload (what `onNotificationOpen` ends in once the snapshot
//   shows the chat), because a browser has no native notification tap to fire.
// It builds the UI and the phone app into a temp folder (--ui-dist / --phone-dist reuse a build), starts its own
// fixtures and Chrome, and removes all of them at the end. It needs nothing but this checkout.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";

import { becomesHealthy, buildApp, goesIdle, medianLow, newDataDir, spawnServer, PAST_ONBOARDING_STORAGE, type BotRow } from "./bench-common.ts";
import { verificationServerArgs, verificationServerEnvironment } from "./control-tako.ts";
import { installedChrome } from "./testing/control-tako-ui.ts";
import { launchChrome, type Chrome, type Page } from "./testing/bench-desktop-page.ts";
import { removeTempDir, waitForExit } from "../apps/server/testing/cleanup.ts";
import { freePortBlock } from "../apps/server/testing/ports.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const { values: opts } = parseArgs({
  options: {
    runs: { type: "string", default: "5" },
    rtt: { type: "string", default: "300" },
    only: { type: "string", default: "desktop,phone" },
    chrome: { type: "string", default: process.env.TAKO_BENCH_CHROME ?? "" },
    "ui-dist": { type: "string" },
    "phone-dist": { type: "string" },
    "delay-static": { type: "boolean", default: false },
    "no-sandbox": { type: "boolean", default: false },
    requests: { type: "boolean", default: false },
    json: { type: "string" },
  },
});
const RUNS = Number(opts.runs);
const RTT_MS = Number(opts.rtt);
const only = new Set(opts.only!.split(",").map((part) => part.trim()));
const QUIET_MS = 800;
const OPEN_CHAT_KEY = "tako.mobile.openChat";

const log = (line: string) => process.stderr.write(`bench-start: ${line}\n`);
const cleanups: Array<() => Promise<void>> = [];
const work = mkdtempSync(join(tmpdir(), "tako-bench-start-"));
cleanups.push(() => removeTempDir(work));

async function distFor(flag: string | undefined, config: string, name: string) {
  if (flag) {
    if (!existsSync(join(flag, "index.html"))) throw new Error(`${flag} has no index.html`);
    return flag;
  }
  const out = join(work, name);
  log(`building ${name}`);
  await buildApp(join(ROOT, config), out, { logLevel: "error" });
  return out;
}

type FixtureBot = BotRow & { messages: Array<{ id: string; role: string }> };
interface Fixture { url: string; stop(): Promise<void>; bots(withMessages?: boolean): Promise<FixtureBot[]>; api(method: string, path: string, body?: unknown): Promise<unknown> }

function request(method: string, url: string, body?: unknown): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = httpRequest(url, { method, headers: { origin: new URL(url).origin, ...(payload ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) } : {}) } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString() }));
    });
    req.on("error", reject);
    req.end(payload);
  });
}

async function startFixture(staticDir: string): Promise<Fixture> {
  const dataDir = newDataDir(tmpdir());
  const port = await freePortBlock([0, 1]);
  const env = verificationServerEnvironment({}, dataDir, port);
  env.TAKO_STATIC_DIR = staticDir;
  env.TAKO_NO_TEST_BOTS = "1";
  const logPath = join(work, `server-${port}.log`);
  const child = spawnServer(verificationServerArgs(env), env, logPath);
  const url = `http://127.0.0.1:${port}`;
  const stop = async () => { await waitForExit(child, { signal: "SIGTERM" }); await removeTempDir(dataDir); };
  cleanups.push(stop);
  const answers = () => request("GET", `${url}/api/health`).then((res) => res.status === 200, () => false);
  if (!await becomesHealthy(child, answers, { pollMs: 50 })) throw new Error(child.exitCode === null ? "the fixture server never answered /api/health" : `the fixture server exited; see ${logPath}`);
  const api = async (method: string, path: string, body?: unknown) => {
    const res = await request(method, `${url}${path}`, body);
    if (res.status >= 400) throw new Error(`${method} ${path}: ${res.status} ${res.text.slice(0, 200)}`);
    return res.text ? JSON.parse(res.text) as unknown : null;
  };
  const bots = async (withMessages = true) => ((await api("GET", `/api/bots${withMessages ? "" : "?messages=0"}`)) as { bots: FixtureBot[] }).bots;
  return { url, stop, bots, api };
}

interface Seeded { botId: string; lastMessageId: string; bots: number }

async function seed(fixture: Fixture): Promise<Seeded> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [join(ROOT, "scripts", "demo", "test-bots.mjs"), "--url", fixture.url], { cwd: ROOT, stdio: "ignore" });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`test-bots exited ${code}`))));
  });
  const have = (await fixture.bots(false)).length;
  for (let index = have; index < 8; index += 1) await fixture.api("POST", "/api/bots", { name: `Bench ${index}` });
  const fleet = await fixture.bots(false);
  const target = fleet[0]!;
  for (let turn = 0; turn < 6; turn += 1) {
    await fixture.api("POST", `/api/bots/${target.id}/messages`, { text: `start bench ${turn}`, threadId: target.threadId });
    if (!await goesIdle(() => fixture.bots(false), target.id)) throw new Error("the fixture's fake engine never went idle");
  }
  // a turn's tool and status rows fold into one row in the chat, so the row to wait for is the reply right after the last send
  const bot = (await fixture.bots()).find((candidate) => candidate.id === target.id)!;
  const lastMessageId = bot.messages[bot.messages.findLastIndex((message) => message.role === "user") + 1]?.id;
  if (!lastMessageId) throw new Error("the target chat has no reply to its last message");
  return { botId: target.id, lastMessageId, bots: fleet.length };
}

const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
const COMPRESSIBLE = new Set([".html", ".js", ".css", ".json", ".svg", ".webmanifest"]);

async function delayProxy(dist: string, fixtureUrl: string, rttMs: number, delayStatic: boolean): Promise<{ url: string; close(): Promise<void> }> {
  const target = new URL(fixtureUrl);
  const gzipped = new Map<string, Buffer>();
  const half = rttMs / 2;
  const hop = (ms: number) => (ms > 0 ? sleep(ms) : Promise.resolve());
  const forwardHeaders = (headers: IncomingHttpHeaders) => ({ ...headers, host: target.host, ...(headers.origin ? { origin: target.origin } : {}) });
  const server: Server = createServer(async (req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (!path.startsWith("/api/") && !path.startsWith("/.well-known/")) {
      await hop(delayStatic ? rttMs : 0);
      let file = normalize(join(dist, path));
      if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) file = join(dist, "index.html");
      const ext = extname(file);
      const headers: Record<string, string | number> = { "content-type": MIME[ext] ?? "application/octet-stream" };
      let body: Buffer = readFileSync(file);
      if (COMPRESSIBLE.has(ext) && String(req.headers["accept-encoding"]).includes("gzip")) {
        body = gzipped.get(file) ?? (gzipped.set(file, gzipSync(body)), gzipped.get(file)!);
        headers["content-encoding"] = "gzip";
      }
      res.writeHead(200, { ...headers, "content-length": body.length });
      res.end(body);
      return;
    }
    await hop(half);
    const upstream = httpRequest({ host: target.hostname, port: target.port, method: req.method, path: req.url, headers: forwardHeaders(req.headers) }, async (answer) => {
      await hop(half);
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    });
    upstream.on("error", () => { res.writeHead(502); res.end(); });
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const close = () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); });
  cleanups.push(close);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close };
}

/** Runs in the page before its scripts: drops the profiler hook bench-desktop-page.ts installs (it walks every React commit),
 * marks when the wanted elements are on screen, and keeps the resource timings. */
const pageScript = (want: { composer: boolean; lastMessageId?: string; rows?: number; openChat?: string }) => `(() => {
  delete window.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  window.EventSource = Object.getPrototypeOf(window.EventSource);
  performance.setResourceTimingBufferSize(2000);
  const want = ${JSON.stringify(want)};
  if (want.openChat) { try { sessionStorage.setItem(${JSON.stringify(OPEN_CHAT_KEY)}, JSON.stringify({ place: "same-origin", chat: want.openChat })); } catch {} }
  const marks = window.__startMarks = {};
  const shown = (el) => {
    if (el && getComputedStyle(el).display === "contents") el = el.firstElementChild;
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
  };
  const tick = () => {
    const now = performance.now();
    const mark = (name, ok) => { if (ok && marks[name] === undefined) marks[name] = now; };
    if (want.rows) {
      const rows = [...document.querySelectorAll("[data-flip-key]")];
      mark("rows", rows.length >= want.rows && shown(rows[0]));
      mark("list", marks.rows !== undefined && !document.querySelector("[data-home-loader]"));
    }
    if (want.lastMessageId) {
      const last = document.querySelector('[data-mid="' + want.lastMessageId + '"]');
      mark("messages", shown(last));
      if (want.composer) mark("chat", shown(last) && shown(document.querySelector("textarea")));
    }
    if (Object.keys(marks).length < ${want.rows ? 2 : want.composer ? 2 : 1}) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})();`;

interface Opened { marks: Record<string, number>; settledMs: number; apiRequests: string[]; allRequests: number }

async function open(chrome: Chrome, url: string, want: Parameters<typeof pageScript>[0], phone: boolean, waitFor: string): Promise<Opened> {
  const page: Page = await chrome.newPage({ storage: PAST_ONBOARDING_STORAGE }, phone ? 390 : 1440, phone ? 844 : 900);
  try {
    if (phone) {
      await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
      await page.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    }
    await page.send("Page.addScriptToEvaluateOnNewDocument", { source: pageScript(want) });
    await page.send("Page.navigate", { url });
    if (!await page.waitFor(`window.__startMarks && window.__startMarks.${waitFor} !== undefined`, 30_000)) {
      const seen = await page.evaluate<string>(`JSON.stringify({ messages: [...document.querySelectorAll("[data-mid]")].map((el) => el.getAttribute("data-mid")).slice(-3), textareas: document.querySelectorAll("textarea").length, rows: document.querySelectorAll("[data-flip-key]").length, text: document.body.innerText.slice(0, 120) })`).catch(() => "?");
      throw new Error(`${url}: ${waitFor} never showed (wanted ${JSON.stringify(want)}; page has ${seen})`);
    }
    const settled = await page.waitFor(`(() => {
      const entries = performance.getEntriesByType("resource");
      const last = Math.max(0, ...entries.map((entry) => entry.responseEnd));
      return performance.now() - last > ${QUIET_MS};
    })()`, 60_000);
    if (!settled) throw new Error(`${url}: requests never settled`);
    return await page.evaluate<Opened>(`(() => {
      const entries = performance.getEntriesByType("resource");
      const api = entries.filter((entry) => new URL(entry.name).pathname.startsWith("/api/") && entry.initiatorType !== "other");
      return { marks: window.__startMarks, settledMs: Math.max(0, ...entries.map((entry) => entry.responseEnd)),
        apiRequests: api.map((entry) => new URL(entry.name).pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}|bot-[\\w-]+/g, ":id")), allRequests: entries.length };
    })()`);
  } finally {
    await page.close();
  }
}

const rows: Array<{ area: string; measure: string; values: number[] }> = [];
const tally: Record<string, Map<string, number[]>> = {};
const add = (area: string, measure: string, values: number[]) => rows.push({ area, measure, values });

async function measure(chrome: Chrome, area: string, url: string, want: Parameters<typeof pageScript>[0], phone: boolean, shows: Record<string, string>, settleName: string) {
  const samples: Record<string, number[]> = { settled: [], api: [], all: [] };
  for (const name of Object.keys(shows)) samples[name] = [];
  const routes = new Map<string, number[]>();
  // the first load fills Chrome's cache with the app's files; it is dropped, as a reopened app has them already
  for (let run = 0; run <= RUNS; run += 1) {
    const opened = await open(chrome, url, want, phone, Object.keys(shows)[0]!);
    if (run === 0) continue;
    for (const name of Object.keys(shows)) samples[name]!.push(opened.marks[name] ?? NaN);
    samples.settled!.push(opened.settledMs);
    samples.api!.push(opened.apiRequests.length);
    samples.all!.push(opened.allRequests);
    const counts = new Map<string, number>();
    for (const route of opened.apiRequests) counts.set(route, (counts.get(route) ?? 0) + 1);
    for (const [route, count] of counts) routes.set(route, [...(routes.get(route) ?? []), count]);
  }
  for (const [name, label] of Object.entries(shows)) add(area, label, samples[name]!);
  add(area, settleName, samples.settled!);
  add(area, "start-up API requests (count)", samples.api!);
  add(area, "all requests incl. files (count)", samples.all!);
  tally[area] = routes;
}

async function main() {
  const chromePath = opts.chrome || installedChrome() || "";
  if (!chromePath || !existsSync(chromePath)) throw new Error("no Chrome found: pass --chrome PATH (or TAKO_BENCH_CHROME)");
  const uiDist = only.has("desktop") ? await distFor(opts["ui-dist"], "vite.config.ts", "ui") : "";
  const phoneDist = only.has("phone") ? await distFor(opts["phone-dist"], "apps/mobile/vite.config.ts", "phone") : "";
  // Chrome on a Linux machine that blocks unprivileged user namespaces needs --no-sandbox; launchChrome takes no flags
  let executable = chromePath;
  if (opts["no-sandbox"]) {
    executable = join(work, "chrome-no-sandbox.sh");
    writeFileSync(executable, `#!/bin/sh\nexec "${chromePath}" --no-sandbox "$@"\n`, { mode: 0o755 });
  }
  const chrome = await launchChrome(executable);
  cleanups.push(() => chrome.close());

  if (only.has("desktop")) {
    log("desktop");
    const fixture = await startFixture(uiDist);
    const seeded = await seed(fixture);
    await measure(chrome, "desktop", fixture.url, { composer: true, lastMessageId: seeded.lastMessageId }, false,
      { chat: "navigation -> composer + last message drawn" }, "navigation -> all start-up requests settled");
    await fixture.stop();
  }

  if (only.has("phone")) {
    log(`phone, ${RTT_MS} ms per round trip`);
    const fixture = await startFixture(phoneDist);
    const seeded = await seed(fixture);
    const proxy = await delayProxy(phoneDist, fixture.url, RTT_MS, Boolean(opts["delay-static"]));
    await measure(chrome, "phone", proxy.url, { composer: false, rows: seeded.bots }, true,
      { rows: "navigation -> chat list rows in the page", list: "navigation -> chat list drawn (loader gone)" }, "navigation -> all start-up requests settled");
    await measure(chrome, "phone tap", proxy.url, { composer: false, lastMessageId: seeded.lastMessageId, openChat: seeded.botId }, true,
      { messages: "notification tap -> chat's messages drawn" }, "tap -> all start-up requests settled");
    await proxy.close();
    await fixture.stop();
  }
}

function print() {
  const width = Math.max(...rows.map((row) => `${row.area}: ${row.measure}`.length));
  console.log(`\nstart time, median of ${RUNS} runs (phone: +${RTT_MS} ms per round trip${opts["delay-static"] ? ", files delayed too" : ", app files local"})`);
  for (const row of rows) {
    const isCount = row.measure.includes("(count)");
    const text = `${isCount ? "" : "ms "}${Math.round(medianLow(row.values))}`;
    console.log(`${`${row.area}: ${row.measure}`.padEnd(width)}  ${text.padStart(9)}   [${row.values.map(Math.round).join(", ")}]`);
  }
  if (opts.requests) {
    for (const [area, routes] of Object.entries(tally)) {
      console.log(`\n${area}: start-up API requests per load (median)`);
      for (const [route, counts] of [...routes].sort((a, b) => medianLow(b[1]) - medianLow(a[1]))) console.log(`  ${String(medianLow(counts)).padStart(3)}  ${route}`);
    }
  }
  if (opts.json) writeFileSync(opts.json, `${JSON.stringify({ at: new Date().toISOString(), runs: RUNS, rttMs: RTT_MS, rows: rows.map((row) => ({ ...row, median: Math.round(medianLow(row.values)) })) }, null, 2)}\n`);
}

let failure: unknown;
try {
  await main();
  print();
} catch (error) {
  failure = error;
} finally {
  for (const cleanup of cleanups.reverse()) await cleanup().catch(() => {});
}
if (failure) { console.error(failure instanceof Error ? failure.stack : failure); process.exit(1); }
process.exit(0);
