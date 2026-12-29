import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { APP_PROTOCOL_VERSION, type AppDocument } from "../../../packages/shared/app.ts";
import { withFirstScript } from "../../../packages/shared/app-frame/document.ts";
import { APP_FRAME_LIMITS } from "../../../packages/shared/app-frame/bridge.ts";
import { LOOK_METHOD } from "../../../packages/shared/app-frame/page-signals.ts";
import { PAGE_HEIGHT } from "../../../packages/shared/app-frame/page-height.ts";
import { pageVariables, phoneSkin, skinScheme, skinTokens } from "../../../packages/shared/app-frame/theme.ts";
import { sandboxDisabled } from "../browser/chrome/host-setup.ts";
import { needsNoSandbox } from "../browser/chrome/identity.ts";
import { launchChrome } from "../browser/chrome/launch.ts";
import { openPage } from "../browser/chrome/print.ts";
import { CdpConnection } from "../browser/cdp/connection.ts";
import { openGate } from "../browser/egress/gate.ts";
import { PICTURE_HEIGHT, type Look, type PageProblem, type SeenAt } from "./seen.ts";
import { WATCHER_SOURCE } from "./watcher.ts";

const WIDTHS = [560, 328] as const;
const GAP = 16;
const LOADING_MS = 8_000, ANSWER_MS = 4_000, WHOLE_CHECK_MS = 20_000;
const REFUSED = "The page may not load from there.";

interface RawFact { kind: string; text?: string; line?: number; file?: string; url?: string; rule?: string }
interface RawSeen { height: number; facts: RawFact[]; state: { done: boolean; problem: string; tooWide: SeenAt["tooWide"]; underFullScreen: string; wordsUnderFullScreen: string } | null; followsWindow: boolean }

const HOLDER_SOURCE = `(function (spec) {
  "use strict";
  var wait = function (ms) { return new Promise(function (done) { setTimeout(done, ms); }); };
  var views = spec.frames.map(function (given) {
    var frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts allow-forms");
    frame.setAttribute("referrerpolicy", "no-referrer");
    frame.style.cssText = "display:block;border:0;width:" + given.width + "px;height:" + spec.start + "px;color-scheme:" + given.scheme;
    var chat = document.createElement("div");
    chat.style.cssText = "background:" + given.background;
    chat.appendChild(frame);
    document.body.appendChild(chat);
    return { given: given, frame: frame, height: 0, movedAt: Date.now(), facts: [], state: null };
  });
  var isFrozen = false;
  window.addEventListener("message", function (event) {
    var view = views.find(function (one) { return one.frame.contentWindow === event.source; }), data = event.data;
    if (!view || !data) return;
    if (data.takoCheck) {
      if (data.takoCheck.kind === "state") view.state = data.takoCheck;
      else if (view.facts.length < 30) view.facts.push(data.takoCheck);
    } else if (data.method === spec.lookMethod) view.frame.style.borderRadius = data.params.hasOwnBackground ? "18px" : "0";
    else if (data.method === "ui/initialize") {
      event.source.postMessage({ jsonrpc: "2.0", id: data.id, result: { protocolVersion: spec.protocol, hostInfo: { name: "tako", version: "check" }, hostCapabilities: {}, hostContext: view.given.context } }, "*");
    } else if (data.method === "ui/notifications/size-changed" && typeof data.params.height === "number") {
      view.height = Math.round(data.params.height);
      view.followsWindow = data.params.followsWindow === true;
      view.movedAt = Date.now();
      if (!isFrozen) view.frame.style.height = Math.max(spec.least, Math.min(spec.most, view.height)) + "px";
    } else if (data.method && data.id !== undefined) event.source.postMessage({ jsonrpc: "2.0", id: data.id, result: {} }, "*");
  });
  var ask = function () { views.forEach(function (view) { view.frame.contentWindow.postMessage({ takoAsk: true }, "*"); }); };
  window.look = async function () {
    views.forEach(function (view) { view.frame.srcdoc = view.given.srcdoc; });
    var end = Date.now() + spec.loadingMs, doneAt = 0;
    while (Date.now() < end) {
      ask();
      await wait(100);
      var done = views.every(function (view) { return view.state && view.state.done && view.height; });
      doneAt = done ? doneAt || Date.now() : 0;
      if (done && Date.now() - doneAt > spec.settleMs && views.every(function (view) { return Date.now() - view.movedAt > 400; })) break;
    }
    var seen = views.map(function (view) { return { height: view.height, facts: view.facts, state: view.state }; });
    isFrozen = true;
    views.forEach(function (view) { view.frame.style.height = view.height + 150 + "px"; });
    await wait(250);
    views.forEach(function (view, index) {
      seen[index].followsWindow = view.followsWindow || view.height > seen[index].height + 100;
      view.frame.style.height = Math.max(spec.least, Math.min(spec.tallest, seen[index].height)) + "px";
    });
    await wait(150);
    return { seen: seen, height: Math.max.apply(null, views.map(function (view) { return view.frame.offsetHeight; })) };
  };
})`;

function holder(frames: Array<{ width: number; scheme: string; background: string; srcdoc: string; context: object }>): string {
  const spec = { frames, lookMethod: LOOK_METHOD, protocol: APP_PROTOCOL_VERSION, start: PAGE_HEIGHT.start, most: PAGE_HEIGHT.most, tallest: PICTURE_HEIGHT, least: APP_FRAME_LIMITS.minHeight, loadingMs: LOADING_MS, settleMs: 1_100 };
  return `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:${GAP}px;display:flex;gap:${GAP}px;align-items:flex-start;background:#808080}</style>` +
    `<body><script>${HOLDER_SOURCE}(${JSON.stringify(spec).replace(/</g, "\\u003c")});</script>`;
}

function skinsFor(choice: string | undefined): readonly [string, string] {
  const [chat, phone] = !choice || choice === "system" ? ["grok-dark", "grok"] : [choice, choice];
  return [chat!, phoneSkin(phone!)];
}

function problemsOf({ facts, state }: RawSeen, linesBefore: number): PageProblem[] {
  const blocked = new Set(facts.filter(({ kind }) => kind === "blocked").map(({ url }) => url));
  const problems = facts.flatMap(({ kind, text = "", line = 0, file, url = "", rule }): PageProblem[] => {
    if (kind === "blocked") return [{ kind, text: `${url} (${rule})` }];
    if (kind === "load") return blocked.has(url) ? [] : [{ kind, text: url }];
    if (kind === "console") return [{ kind, text }];
    const where = line > linesBefore ? ` (line ${line - linesBefore})` : file && file !== "about:srcdoc" ? ` (${file})` : "";
    return [{ kind: "script", text: `${text}${where}` }];
  });
  if (state?.problem) problems.push({ kind: "shell", text: state.problem });
  return [...new Map(problems.map((problem) => [`${problem.kind} ${problem.text}`, problem])).values()].slice(0, 8);
}

export interface PageToLookAt {
  document: AppDocument;
  linesBefore: number;
  skin?: string;
}

async function lookWith(executablePath: string, folder: string, { document, linesBefore, skin }: PageToLookAt, onStarted: (close: () => Promise<unknown>) => void): Promise<Look> {
  const allowed = new Set([...document.network.connect, ...document.network.resources].map((from) => {
    const url = new URL(from);
    return `${url.hostname}:${url.port || (url.protocol === "https:" ? 443 : 80)}`;
  }));
  const gate = await openGate({ refuseName: ({ host, port }) => allowed.has(`${host}:${port}`) ? null : REFUSED, decide: async () => null });
  onStarted(() => gate.close());
  const chrome = await launchChrome({
    executablePath, userDataDir: join(folder, "browser"), host: existsSync("/.dockerenv") ? "container" : "desktop",
    sandbox: !needsNoSandbox() && !sandboxDisabled(process.env), egressPort: gate.port, handshakeTimeoutMs: WHOLE_CHECK_MS,
  });
  onStarted(() => chrome.close(0));
  const skins = skinsFor(skin), srcdoc = withFirstScript(document.srcdoc, WATCHER_SOURCE);
  const watcherLines = WATCHER_SOURCE.split("\n").length - 1;
  const frames = WIDTHS.map((width, index) => {
    const tokens = skinTokens(skins[index]!), scheme = skinScheme(skins[index]!), variables = pageVariables((token) => tokens[token]);
    return { width, scheme, srcdoc, background: tokens["--color-app"]!,
      context: { theme: scheme, styles: { variables }, displayMode: "inline", containerDimensions: { width, maxHeight: PAGE_HEIGHT.most } } };
  });
  const file = join(folder, "check.html");
  await writeFile(file, holder(frames), { mode: 0o600 });
  const page = await openPage(new CdpConnection(chrome.transport), pathToFileURL(file).href, LOADING_MS);
  const width = WIDTHS.reduce((sum, one) => sum + one + GAP, GAP);
  await page.send("Emulation.setDeviceMetricsOverride", { width, height: PICTURE_HEIGHT + 2 * GAP, deviceScaleFactor: 1, mobile: false });
  const { result } = await page.send<{ result: { value: { seen: RawSeen[]; height: number } } }>("Runtime.evaluate",
    { expression: "look()", awaitPromise: true, returnByValue: true }, { pageWorld: true, timeoutMs: LOADING_MS + ANSWER_MS });
  const { seen, height } = result.value;
  const { data } = await page.send<{ data: string }>("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width, height: height + 2 * GAP, scale: 1 } }, { timeoutMs: ANSWER_MS });
  return { ok: true, picture: data, seen: seen.map((one, index) => ({
    width: WIDTHS[index]!, scheme: skinScheme(skins[index]!), height: one.height, problems: problemsOf(one, linesBefore + watcherLines),
    tooWide: one.state?.tooWide ?? [], underFullScreen: one.state?.underFullScreen ?? "", wordsUnderFullScreen: one.state?.wordsUnderFullScreen ?? "", followsWindow: one.followsWindow, stillLoading: !one.state?.done,
  })) };
}

export type PageLooker = (page: PageToLookAt) => Promise<Look>;

export function createPageLooker(deps: { browser(): string | null; folder: string }): PageLooker {
  let last: Promise<unknown> = Promise.resolve();
  return async (page) => {
    const closers: Array<() => Promise<unknown>> = [];
    const close = () => Promise.allSettled(closers.splice(0).reverse().map((one) => one()));
    let isOver = false, isStarted = false;
    const onStarted = (closer: () => Promise<unknown>) => { if (isOver) void closer().catch(() => undefined); else closers.push(closer); };
    const work = last.then(async (): Promise<Look> => {
      isStarted = true;
      const executable = isOver ? null : deps.browser();
      if (!executable) return { ok: false, why: "this computer has no browser that Tako can use" };
      await mkdir(deps.folder, { recursive: true, mode: 0o700 });
      const folder = await mkdtemp(join(deps.folder, "check-"));
      try {
        return await lookWith(executable, folder, page, onStarted);
      } finally {
        await close();
        await rm(folder, { recursive: true, force: true, maxRetries: 5 });
      }
    }).catch((error: Error): Look => ({ ok: false, why: `the browser failed: ${error.message}` }));
    last = work;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<Look>((resolve) => {
      timer = setTimeout(() => resolve({ ok: false, why: isStarted ? `it took longer than ${WHOLE_CHECK_MS / 1_000} seconds; a script in it may never end` : "other pages were being checked" }), WHOLE_CHECK_MS);
    });
    const look = await Promise.race([work, late]);
    clearTimeout(timer);
    isOver = true;
    void close();
    return look;
  };
}
