import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { DesignCardPayload } from "../../packages/shared/design/card.ts";
import type { Design } from "../../packages/shared/design/design.ts";
import { NOTICES } from "../../apps/web/src/lib/notices.ts";
import { SIDEBAR_DENSITY_KEY } from "../../apps/web/src/lib/sidebar-preferences.ts";
import { launchVerificationServer, runControlTako, type VerificationServer } from "../control-tako.ts";
import { openGalleryTab, type GalleryTab } from "./chat-gallery/cdp.ts";
import { tripsPictureRoute } from "./chat-gallery/design-picture-route.ts";
import { DESIGN_ID, tripsCard, tripsDesign } from "./chat-gallery/design-samples.ts";
import { ensureUiBrowser } from "./control-tako-ui.ts";
import { fixtureApi, mountPreview, NO_HOT_RELOAD_IN_A_PREVIEW, type MountedPreview } from "./preview-fixture.ts";

const BOTS = { Pepper: "orange", Research: "pink", Inbox: "teal", Writer: "yellow", Travel: "blue", Recipes: "coral", Notes: "green", Ledger: "purple" };
const WIDTH_WITH_BOT_LIST = 1440;
const WAIT_MS = 15_000;
export const CARD = `[data-design-card="${DESIGN_ID}"]`;
export const CANVAS = "[data-design-canvas]";
export const CLOSE = "[data-side-tab]:has([aria-selected=true]) [data-side-close]";
export const SURFACE = "[data-canvas-surface]";
export const COMPOSER = "[data-tour=composer] textarea";
export const [TODAY_TO_TRIP, SCREEN_W, SCREEN_H] = [470, 390, 844];

type Said = { role: "user" | "bot"; text: string };
const TALK: Said[] = [
  { role: "user", text: "Morning! Anything I should know before the weekend?" },
  { role: "bot", text: "Two things. The train on Friday leaves twenty minutes earlier than usual because of the track work near the river, and the cabin asks for the names of everyone who stays the night." },
  { role: "user", text: "Got it. I keep all of that in five different apps, which is silly for a trip of two days." },
  { role: "bot", text: "It is. A small app could hold the plan, the bookings and the packing list in one place, and it would only need three Screens." },
  { role: "user", text: "Can you design it? Something calm, with a photo of the place at the top." },
];
const ANSWER: Said = { role: "bot", text: "Here is a first version with three Screens: today, the trip itself, and its packing list. The trip Screen is dark so that it stands apart from the other two." };

export interface Mark { x: number; y: number; w: number; inView: boolean }
export interface Frame { at: number; marks: Record<string, Mark> }
export interface Look { width?: number; height?: number; sidebar?: "comfortable" | "avatars"; reducedMotion?: boolean; phone?: boolean; graphics?: boolean; talk?: "asked" | "answered" }

export interface DesignsApp {
  design: Design | null;
  readonly threadId: string;
  readonly page: number;
  unreadable: boolean;
  readonly botId: string;
  readonly dataDir: string;
  readonly files: Map<string, Promise<Uint8Array>>;
  readonly request: GalleryTab["request"];
  evaluate(expression: string): Promise<any>;
  until(expression: string, what: string): Promise<void>;
  load(look?: Look): Promise<void>;
  reload(): Promise<void>;
  resize(width: number, height: number): Promise<void>;
  change(changes: Partial<DesignCardPayload>): Promise<void>;
  frame(value: object): Promise<void>;
  say(id: string, message: object): Promise<object>;
  box(selector: string): Promise<{ x: number; y: number; width: number; height: number }>;
  move(x: number, y: number): Promise<void>;
  click(selector: string): Promise<void>;
  clickAt(at: { x: number; y: number }, shift?: boolean): Promise<void>;
  doubleClick(at: { x: number; y: number }): Promise<void>;
  drag(from: { x: number; y: number }, to: { x: number; y: number }): Promise<void>;
  wheel(at: { x: number; y: number }, delta: { x?: number; y?: number }, ctrl?: boolean): Promise<void>;
  press(key: string, code?: string, ctrl?: boolean): Promise<void>;
  type(text: string): Promise<void>;
  settled(): Promise<void>;
  slowTo(rate: number): Promise<void>;
  shot(file: string): Promise<void>;
  asked(address: RegExp): boolean;
  errors: string[];
  close(): Promise<void>;
}

/** Where the Canvas has put the first Screen, in page pixels, and how far it is zoomed. */
export async function canvasView(app: DesignsApp): Promise<{ x: number; y: number; zoom: number }> {
  const today = await app.box("[data-canvas-screen=today]"), trip = await app.box("[data-canvas-screen=trip]");
  return { x: today.x, y: today.y + today.height, zoom: (trip.x - today.x) / TODAY_TO_TRIP };
}

export async function openDesignsApp(): Promise<DesignsApp> {
  let fixture: VerificationServer | undefined;
  let preview: MountedPreview | undefined;
  let tab: GalleryTab | undefined;
  const close = async () => {
    await tab?.close();
    await preview?.close();
    await fixture?.close();
  };
  try {
    const tools = await ensureUiBrowser();
    if (!tools.chrome) throw new Error("needs the pinned Chrome for Testing");
    fixture = await launchVerificationServer(process.env);
    const { url, dataDir } = fixture.info;
    const api = fixtureApi(url, { headers: { origin: url } });
    await api("PATCH", "/api/config", { language: "en" });
    for (const name of Object.keys(BOTS)) await runControlTako(["new-bot", "--name", name, "--url", url]);
    const everyBot = async () => (await api("GET", "/api/bots") as { bots: Array<{ id: string; name: string; threadId: string; defaultBot?: boolean; messages: Array<{ id: string }> }> }).bots;
    const bots = await everyBot();
    for (const bot of bots) await api("PATCH", `/api/bots/${bot.id}`, bot.defaultBot ? { welcomed: true, color: "silver" } : { color: BOTS[bot.name as keyof typeof BOTS] });
    const named = (name: string) => bots.find((bot) => bot.name === name)!;
    for (const name of ["Writer", "Travel", "Recipes"]) await api("PATCH", `/api/bots/${named(name).id}`, { pinned: true });
    await api("POST", "/api/sidebar-sections", { name: "Work", botIds: [named("Research").id, named("Notes").id] });
    const pepper = named("Pepper");

    preview = await mountPreview(fixture, {
      entry: "/scripts/testing/designs-preview.tsx", route: "/__designs.html", title: "Designs", logLevel: "warn", hmr: false,
      extraRoutes: [
        await tripsPictureRoute(),
        { path: `/api/bots/${pepper.id}/designs/${DESIGN_ID}`, method: "GET", handler: (_req, res) => {
          res.statusCode = app.unreadable ? 500 : app.design ? 200 : 404;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(res.statusCode === 200 ? app.design : { error: "no Design" }));
        } },
        { path: new RegExp(`^/api/bots/${pepper.id}/designs/files/`), method: "GET", handler: async (req, res) => {
          const bytes = await app.files.get(basename(req.url!));
          res.statusCode = bytes ? 200 : 404;
          res.end(bytes);
        } },
      ],
    });
    tab = await openGalleryTab(tools.chrome, join(dataDir, "chrome"), dataDir, NOTICES);
    const { request, evaluate } = tab;
    await request("Animation.enable");
    let rate = 1;
    let page = 0;
    let reduced = false;
    let card = { id: "design", design: tripsCard(pepper.id, "done") };
    const errors: string[] = [];
    let requests: string[] = [];
    let talked: "asked" | "answered" = "answered";
    let lastSaid: string | null = null;
    await request("Network.enable");
    tab.on((method, params) => {
      if (method === "Network.requestWillBeSent") requests.push(params.request.url);
      const said = method === "Runtime.exceptionThrown" ? params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text : "";
      if (said && !said.includes(NO_HOT_RELOAD_IN_A_PREVIEW)) errors.push(said);
    });

    const until = async (expression: string, what: string) => {
      const end = Date.now() + WAIT_MS;
      while (!(await evaluate(`Boolean(${expression})`).catch(() => false))) {
        if (Date.now() > end) throw new Error(`${what} never came: ${await evaluate("document.body.innerText.slice(0, 400)")}`);
        await delay(50);
      }
    };
    const frame = (value: object) => evaluate(`window.__frame(${JSON.stringify(value)})`);
    const reload = async () => {
      requests = [];
      page += 1;
      await evaluate("window.__leaving = true");
      await request("Page.reload");
      await until("window.__frame && !window.__leaving", "the reloaded page");
      await talk();
    };
    const talk = async () => {
      await until(`document.querySelector('[data-sidebar-bot-row="${pepper.id}"]') && !document.querySelector("[data-boot-cover]")`, "the bot list");
      await evaluate(`document.querySelector('[data-sidebar-bot-row="${pepper.id}"]').click()`);
      await until(`document.querySelector('${COMPOSER}')`, "the message box");
      lastSaid = (await everyBot()).find((bot) => bot.id === pepper.id)!.messages.at(-1)?.id ?? null;
      let at = Date.now() - 600_000;
      const text = (said: Said, index: number) => ({ id: `said-${index}`, kind: "text", ...said, ...(said.role === "bot" ? { turnTerminal: true } : {}) });
      const design = { role: "bot", kind: "design", design: tripsCard(pepper.id, "done"), id: "design" };
      const isAnswered = talked === "answered";
      for (const row of [...TALK.map(text), ...(isAnswered ? [design, text(ANSWER, TALK.length)] : [])]) {
        const message = await app.say(row.id, { ...row, at: (at += 30_000) });
        if (row === design) card = { ...message, id: row.id, design: design.design };
      }
      await until(isAnswered ? `document.querySelector('${CARD}') && document.body.innerText.includes("Here is a first version")` : `document.body.innerText.includes(${JSON.stringify(TALK.at(-1)!.text)})`, "the conversation");
      await evaluate("document.fonts.ready");
      await delay(700);
    };
    const mouse = (type: string, x: number, y: number, extra: object = {}) => request("Input.dispatchMouseEvent", { type, x, y, ...extra });
    const press = async ({ x, y }: { x: number; y: number }, clickCount: number, shift = false) => {
      const button = { button: "left", clickCount, modifiers: shift ? 8 : 0 };
      await mouse("mouseMoved", x, y);
      await mouse("mousePressed", x, y, button);
      await mouse("mouseReleased", x, y, button);
    };
    const box = (selector: string) => evaluate(`(() => { const { x, y, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x, y, width, height }; })()`);

    const app: DesignsApp = {
      design: tripsDesign(pepper.id),
      threadId: pepper.threadId,
      get page() { return page; },
      unreadable: false,
      botId: pepper.id,
      dataDir,
      files: new Map(),
      request, evaluate, until, box, reload, frame, errors, close,
      asked: (address) => requests.some((one) => address.test(one)),
      async load({ width = 1440, height = 900, sidebar = "comfortable", reducedMotion = false, phone = false, graphics = false, talk: said = "answered" } = {}) {
        reduced = reducedMotion;
        talked = said;
        app.design = tripsDesign(pepper.id);
        await request("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduced ? "reduce" : "no-preference" }] });
        await app.resize(WIDTH_WITH_BOT_LIST, height);
        page += 1;
        await request("Page.navigate", { url: `${preview!.previewUrl}?skin=grok${phone ? "&phone=1" : ""}${graphics ? "&graphics=1" : ""}` });
        await until("window.__frame", "the page");
        const { identifier } = await request("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.clear(); localStorage.setItem(${JSON.stringify(SIDEBAR_DENSITY_KEY)}, "${sidebar}")` });
        await reload();
        await request("Page.removeScriptToEvaluateOnNewDocument", { identifier });
        if (width !== 1440) await app.resize(width, height);
        await app.slowTo(rate);
      },
      async resize(width, height) {
        await request("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
        await delay(300);
      },
      async say(id, said) {
        const message = { id, at: Date.now(), parentId: lastSaid, ...said };
        lastSaid = id;
        await frame({ kind: "message", threadId: pepper.threadId, message });
        return message;
      },
      async change(changes) {
        card = { ...card, design: { ...card.design, ...changes } };
        await frame({ kind: "message.patch", threadId: pepper.threadId, message: card });
      },
      move: async (x, y) => { await mouse("mouseMoved", x, y); },
      async click(selector) {
        const { x, y, width, height } = await box(selector);
        await press({ x: x + width / 2, y: y + height / 2 }, 1);
      },
      clickAt: (at, shift) => press(at, 1, shift),
      async doubleClick(at) {
        await press(at, 1);
        await press(at, 2);
      },
      async drag(from, to) {
        await mouse("mouseMoved", from.x, from.y);
        await mouse("mousePressed", from.x, from.y, { button: "left", clickCount: 1 });
        for (let step = 1; step <= 5; step++) await mouse("mouseMoved", from.x + ((to.x - from.x) * step) / 5, from.y + ((to.y - from.y) * step) / 5, { button: "left", buttons: 1 });
        await mouse("mouseReleased", to.x, to.y, { button: "left", clickCount: 1 });
      },
      wheel: async (at, { x = 0, y = 0 }, ctrl = false) => { await mouse("mouseWheel", at.x, at.y, { deltaX: x, deltaY: y, modifiers: ctrl ? 2 : 0 }); },
      async press(key, code = key, ctrl = false) {
        const text = ctrl ? undefined : key.length === 1 ? key : key === "Enter" ? "\r" : undefined;
        const modifiers = ctrl ? 2 : 0;
        const windowsVirtualKeyCode = { Enter: 13, Escape: 27, Tab: 9, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[key] ?? 0;
        await request("Input.dispatchKeyEvent", { type: "keyDown", key, code, modifiers, windowsVirtualKeyCode, ...(text ? { text, unmodifiedText: text } : {}) });
        await request("Input.dispatchKeyEvent", { type: "keyUp", key, code, modifiers, windowsVirtualKeyCode });
      },
      type: async (text) => { await request("Input.insertText", { text }); },
      async settled() {
        // Chrome leaves a transition with a negative currentTime running for good when Animation.setPlaybackRate changes under it.
        await until(`!document.getAnimations().some((one) => one.timeline === document.timeline && one.playState === "running" && one.currentTime >= 0 && one.effect?.getComputedTiming().iterations !== Infinity)`, "the end of the move");
        await delay(50);
      },
      async slowTo(next) {
        rate = next;
        await request("Animation.setPlaybackRate", { playbackRate: next });
      },
      async shot(file) {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, Buffer.from((await request("Page.captureScreenshot", { format: "png" })).data, "base64"));
      },
    };
    return app;
  } catch (error) {
    await close();
    throw error;
  }
}
