import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { GalleryTab } from "../chat-gallery/cdp.ts";
import { selfContainedPageProbe, type Seen } from "./probe.ts";

export type Press = string | { on: string; says?: string; button?: "right" } | { types: string } | { key: keyof typeof KEYS };

export interface Route {
  reach: readonly Press[];
  open: Press;
  leave: readonly Press[];
  area: string;
  alsoPushes?: string;
  leaveOnceThereIs?: string;
}

export interface Asked { method: string; address: string }
export interface Opening extends Seen { asked: Asked[]; askedAnyway: Asked[]; keptAsking: Asked[] }
export interface Visit { first: Opening; second: Opening }

export interface Measure {
  visit(route: Route, shots?: string): Promise<Visit>;
}

const WAIT_MS = 15_000;
const QUIET_MS = 500;
const SETTLE_MS = 150;
const DRAWN_BETWEEN_REPLIES_MS = 50;
const PAST_A_ONE_SECOND_TIMER_MS = 1_200;
const LONGEST_MS = 12_000;
const ASKS_OF_A_TIMER = 3;
const LIVE_STREAM = /\/api\/events(?:\?|$)/;

interface Sent extends Asked { sentAt: number; answeredAt: number | null }

export const sameAsk = (a: Asked, b: Asked) => a.method === b.method && a.address === b.address;

const isOnATimer = (one: Asked, among: readonly Sent[]) => {
  const same = among.filter((other) => sameAsk(one, other)), firstAnswer = Math.min(...same.map(({ answeredAt }) => answeredAt ?? Infinity));
  return same.length >= ASKS_OF_A_TIMER && same.some(({ sentAt }) => sentAt > firstAnswer);
};

const KEYS = {
  Escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
  Backspace: { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 },
  "Ctrl+F": { key: "f", code: "KeyF", windowsVirtualKeyCode: 70, modifiers: 2 },
} as const;

const findPress = (selector: string, says: string | null) => {
  return `[...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.getClientRects().length && !one.closest("[inert]") && (${JSON.stringify(says)} === null || one.innerText.replace(/\\s+/g, " ").trim().startsWith(${JSON.stringify(says)})))`;
};

export async function measureWith(tab: GalleryTab, { slowMs, shorten = (address) => address }: { slowMs: number; shorten?: (address: string) => string }): Promise<Measure> {
  const { request, evaluate } = tab;
  let isSlow = false;
  let asked: Sent[] = [];
  let firstReplyAt = Infinity;
  let lastReplyAt = 0;
  const inFlight = new Map<string, Sent>();

  const letGo = (requestId: string) => request("Fetch.continueRequest", { requestId }).catch(() => undefined);
  tab.on((method, params) => {
    if (method !== "Fetch.requestPaused") return;
    if (LIVE_STREAM.test(params.request.url) || !isSlow) return void letGo(params.requestId);
    lastReplyAt = Math.max(Date.now() + slowMs, lastReplyAt + DRAWN_BETWEEN_REPLIES_MS);
    setTimeout(() => { firstReplyAt = Math.min(firstReplyAt, Date.now()); void letGo(params.requestId); }, lastReplyAt - Date.now());
  });
  tab.on((method, params) => {
    if (method === "Network.requestWillBeSent") {
      const url = new URL(params.request.url);
      if (!url.pathname.startsWith("/api/") || LIVE_STREAM.test(params.request.url)) return;
      const one = { method: params.request.method, address: shorten(url.pathname + url.search), sentAt: Date.now(), answeredAt: null };
      asked.push(one);
      inFlight.set(params.requestId, one);
    } else if (method === "Network.loadingFinished" || method === "Network.loadingFailed") {
      const one = inFlight.get(params.requestId);
      if (one) one.answeredAt = Date.now();
      inFlight.delete(params.requestId);
    } else if (method === "Page.frameNavigated" && !params.frame.parentId) {
      inFlight.clear();
    }
  });
  await request("Network.enable");
  await request("Fetch.enable", { patterns: [{ urlPattern: "*/api/*", requestStage: "Request" }] });

  const until = async (expression: string, what: string) => {
    for (const end = Date.now() + WAIT_MS; !(await evaluate(`Boolean(${expression})`).catch(() => false)); await delay(30)) {
      if (Date.now() > end) throw new Error(`${what} never came; the page showed: ${await evaluate(`document.body.innerText.replace(/\\s+/g, " ").slice(0, 300)`)}`);
    }
  };
  const press = async (what: Press) => {
    if (typeof what === "object" && "types" in what) return void await request("Input.insertText", { text: what.types });
    if (typeof what === "object" && "key" in what) {
      await request("Input.dispatchKeyEvent", { ...KEYS[what.key], type: "rawKeyDown" });
      return void await request("Input.dispatchKeyEvent", { ...KEYS[what.key], type: "keyUp" });
    }
    const { on, says = null, button: side = "left" } = typeof what === "string" ? { on: what } : what;
    const found = findPress(on, says), said = JSON.stringify(what);
    await until(found, said);
    await evaluate(`${found}.scrollIntoView({ block: "nearest", inline: "nearest" })`);
    await until(`!document.getAnimations().some((one) => one.playState === "running" && one.effect?.getComputedTiming().iterations !== Infinity)`, `the end of the motion before ${said}`);
    const place = `(() => {
      const element = ${found}, { x, y, width, height } = element.getBoundingClientRect(), at = { x: x + width / 2, y: y + height / 2 };
      const top = document.elementFromPoint(at.x, at.y);
      return element.contains(top) || top?.contains(element) ? at : null;
    })()`;
    await until(place, `a clear way to ${said}`);
    const at = await evaluate(place) as { x: number; y: number };
    const button = { x: at.x, y: at.y, button: side, clickCount: 1 };
    await request("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    await request("Input.dispatchMouseEvent", { ...button, type: "mousePressed" });
    await request("Input.dispatchMouseEvent", { ...button, type: "mouseReleased" });
  };
  const quiet = async (atLeastMs: number, afterMs = QUIET_MS) => {
    const from = Date.now(), askedBefore = asked.length;
    for (;;) {
      const sinceThen = asked.slice(askedBefore);
      const answered = Math.max(from, ...asked.filter((one) => !isOnATimer(one, sinceThen)).map(({ answeredAt }) => answeredAt ?? 0));
      if ([...inFlight.values()].every((one) => isOnATimer(one, sinceThen)) && Date.now() - answered > afterMs && Date.now() - from > atLeastMs) return;
      if (Date.now() - from > LONGEST_MS) throw new Error(`the page never stopped asking the server; still waiting for ${[...inFlight.values()].map(({ address }) => address).join(", ") || "nothing"}`);
      await delay(50);
    }
  };
  const photograph = async (file: string) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from((await request("Page.captureScreenshot", { format: "png" })).data, "base64"));
  };

  const openOnce = async ({ open, area, alsoPushes = area }: Route, anyway: Asked[], shot: string | undefined): Promise<Opening> => {
    await evaluate("window.__openTwice.arm()");
    [asked, firstReplyAt, isSlow] = [[], Infinity, true];
    try {
      await press(open);
      await until(`window.__openTwice.isStill(${JSON.stringify(area)})`, area);
      if (shot) await photograph(`${shot}-waiting.png`);
      await evaluate(`window.__openTwice.watch(${JSON.stringify(alsoPushes)})`);
      if (Date.now() > firstReplyAt) throw new Error(`the first reply came before ${area} stood still: slow the replies by more than ${slowMs} ms`);
      await quiet(slowMs + QUIET_MS, PAST_A_ONE_SECOND_TIMER_MS);
      const seen = await evaluate("window.__openTwice.finish()") as Seen;
      if (shot) await photograph(`${shot}-answered.png`);
      const all = asked.map(({ method, address }) => ({ method, address }));
      return { ...seen, asked: all.filter((one) => !anyway.some((other) => sameAsk(one, other))), askedAnyway: all.filter((one) => anyway.some((other) => sameAsk(one, other))), keptAsking: all.filter((one) => isOnATimer(one, asked)) };
    } finally {
      isSlow = false;
    }
  };

  return {
    async visit(route, shots) {
      await evaluate(`(${selfContainedPageProbe.toString()})()`);
      for (const step of route.reach) { await press(step); await quiet(SETTLE_MS, SETTLE_MS); }
      await quiet(QUIET_MS);
      asked = [];
      await delay(slowMs + 2 * QUIET_MS);
      const anyway = asked.map(({ method, address }) => ({ method, address }));
      const first = await openOnce(route, anyway, shots && `${shots}-first`);
      if (route.leaveOnceThereIs) await until(`document.querySelector(${JSON.stringify(route.leaveOnceThereIs)}) !== null`, route.leaveOnceThereIs);
      for (const step of route.leave) { await press(step); await quiet(SETTLE_MS, SETTLE_MS); }
      await until(`!document.querySelector(${JSON.stringify(route.area)})`, `the end of ${route.area}`);
      await quiet(QUIET_MS);
      const second = await openOnce(route, anyway, shots && `${shots}-second`);
      return { first, second };
    },
  };
}
