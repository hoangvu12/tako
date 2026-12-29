import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlTako, type VerificationServer } from "../control-tako.ts";
import { ensureUiBrowser } from "./control-tako-ui.ts";
import { fixtureApi, mountPreview, NO_HOT_RELOAD_IN_A_PREVIEW, REPO_ROOT, type MountedPreview } from "./preview-fixture.ts";
import { openGalleryTab, type GalleryTab } from "./chat-gallery/cdp.ts";
import { runLanes, uiLanes } from "./ui-lanes.ts";
import type { LayoutIssue } from "./chat-gallery/layout-audit.ts";
import { ADVANCED_PAGES, SETTINGS_PANES } from "../../packages/shared/app-places.ts";
import { NOTICES } from "../../apps/web/src/lib/notices.ts";
import { BEAT_ORDER, type BeatId } from "../../apps/web/src/lib/onboarding.ts";

const enabled = process.env.TAKO_UI_E2E === "1";
if (!enabled) console.log("skipping the surfaces gallery: set TAKO_UI_E2E=1 for isolated browser qualification");

const SETTINGS_PANE = new Map([...ADVANCED_PAGES.flatMap(({ sections }) => sections.map((section) => [section, "advanced"] as const)),
  ...SETTINGS_PANES.filter(({ id }) => id !== "advanced" && id !== "bots").flatMap(({ id, sections }) => sections.map((section) => [section, id] as const)), ["advanced", "advanced"] as const]);
const PANEL: Record<string, string> = {
  overview: "[data-panel-tabpanel=details]", model: "[data-panel-tabpanel=details]", history: "[data-panel-tabpanel=details]", usage: "[data-panel-tabpanel=details]",
  library: "[data-panel-tabpanel=advanced]", access: "[data-panel-tabpanel=advanced]", voice: "[data-panel-tabpanel=advanced]",
  identity: "#settings-panel-bots", soul: "#settings-panel-bots", skills: "#settings-panel-bots", memory: "#settings-panel-bots",
  permissions: "#settings-panel-bots", routines: "[data-panel-page-view=routines]",
};
const DIALOGS: Record<string, string> = {
  shortcuts: `{ type: "toggleShortcuts", open: true }`,
  "connect-apps": `{ type: "togglePlugins", open: true, surface: "apps" }`,
  "mcp-servers": `{ type: "togglePlugins", open: true, surface: "mcp" }`,
  computer: `{ type: "toggleComputer", open: true }`,
  "welcome-replay": `{ type: "toggleWelcome", open: true }`,
};
const ONBOARDING: readonly BeatId[] = BEAT_ORDER;
/** Typing into the composer the way a person does, so React sees the change. */
const TYPE = (text: string) => `(() => { const field = document.querySelector("textarea[aria-label]"); if (!field) return false; field.focus();
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(field, ${JSON.stringify(text)});
  field.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`;
const MODEL_TRIGGER = "[data-panel-row=model] [data-tour=model]";
const OPEN_PICKER = `(() => { const trigger = document.querySelector(${JSON.stringify(MODEL_TRIGGER)}); if (!trigger) return false; trigger.click();
  return new Promise((done) => setTimeout(() => done(Boolean(document.querySelector("[data-model-picker-content]"))), 400)); })()`;
const PICKER_STARRED = `(async () => { if (!(await ${OPEN_PICKER})) return false; const stars = [...document.querySelectorAll("[data-picker-list] [data-star-toggle]")];
  if (stars.length < 3) return false; stars[1].click(); await new Promise((done) => setTimeout(done, 100)); stars[2].click();
  await new Promise((done) => setTimeout(done, 100)); document.querySelector('[data-picker-tab="starred"]').click();
  return new Promise((done) => setTimeout(() => done(document.querySelectorAll("[data-picker-list] [data-model-row]").length === 2), 300)); })()`;
const CHAT: Record<string, Pick<Surface, "open" | "run" | "shows">> = {
  empty: { open: `{ type: "select", id: window.__surfaceGallery.botId }` },
  typing: { shows: "[data-composer-send]", open: `{ type: "select", id: window.__surfaceGallery.botId }`, run: TYPE("Can you sort out the payouts report and book the call for Monday?") },
  error: { open: `{ type: "error", message: "Couldn't reach the server. Check your connection and try again." }` },
  notice: { open: `{ type: "notice", notice: { kind: "note", botName: null, text: "Pepper is set up. Say hi to get started." } }` },
};

const ALL_VIEWPORTS = [
  { id: "desktop", width: 1280, height: 860, touch: false },
  { id: "min", width: 768, height: 520, touch: false },
  { id: "phone", width: 390, height: 844, touch: true },
] as const;
type ViewportId = (typeof ALL_VIEWPORTS)[number]["id"];
const VIEWPORT_IDS = (process.env.TAKO_SURFACES_VIEWPORTS ?? "desktop,phone").split(",");
// touch emulation sticks once on, so phones run last
const VIEWPORTS = ALL_VIEWPORTS.filter((one) => VIEWPORT_IDS.includes(one.id));
const SKINS = (process.env.TAKO_SURFACES_SKINS ?? "grok").split(",");
const ONLY = process.env.TAKO_SURFACES_ONLY?.split(",");
type Surface = { id: string; open: string | null; onboarding?: BeatId; scope: string; run?: string; ready?: string; query?: string; hover?: string; shows?: string; on?: readonly ViewportId[]; phoneFirst?: string };
const COMPUTER: readonly ViewportId[] = ["desktop", "min"];
const DIALOG_SCOPE = `[role=dialog], [role=alertdialog], [aria-modal=true]`;

const TABS_DRAWN = `[...document.querySelectorAll("[role=tabpanel]")].every((panel) => !panel.getClientRects().length || panel.innerText.trim() !== "" || panel.querySelector("img, svg, input, button") !== null)`;
const COVER_CHECK = `(() => {
  const modal = [...document.querySelectorAll('[aria-modal="true"], [role="alertdialog"], dialog[open]')].filter((one) => one.getClientRects().length).at(-1);
  if (!modal) return [];
  const w = innerWidth, h = innerHeight, box = modal.getBoundingClientRect();
  const points = { "top left": [3, 3], "top right": [w - 4, 3], "bottom left": [3, h - 4], "bottom right": [w - 4, h - 4],
    "toolbar": [Math.min(240, w * 0.2), 28], "chat header": [w * 0.62, 30], "sidebar footer": [Math.min(120, w * 0.12), h - 30],
    "sidebar": [Math.min(120, w * 0.12), h * 0.4], "composer": [w * 0.62, h - 40], "chat": [w * 0.62, h * 0.5] };
  const issues = [];
  for (const [where, [x, y]] of Object.entries(points)) {
    if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) continue;
    const hit = document.elementFromPoint(x, y);
    if (!hit) continue;
    const scrim = hit === modal || modal.contains(hit) || hit.contains(modal) || /scrim|backdrop/.test(String(hit.className)) || hit.matches("dialog[open]");
    if (!scrim) issues.push({ kind: "overlap", hard: true, where, detail: "above the open dialog's scrim: " + (hit.closest("[data-sidebar-footer], [data-glass-bar], [data-chathead-row], aside, nav, button")?.tagName ?? hit.tagName).toLowerCase() + " " + String(hit.className).slice(0, 60) });
  }
  return issues;
})()`;

const CLICK = (selector: string, nth = 0) => `(() => { const all = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((one) => one.getClientRects().length);
  const el = all[${nth}]; if (!el) return false; el.scrollIntoView({ block: "nearest" });
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) el.dispatchEvent(new (type.startsWith("pointer") ? PointerEvent : MouseEvent)(type, { bubbles: true, button: 0 }));
  el.click(); return true; })()`;
const CONTEXT = (selector: string, nth = 0) => `(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((one) => one.getClientRects().length)[${nth}];
  if (!el) return false; const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.top + 12, button: 2 })); return true; })()`;
const click = (selector: string, nth = 0) => ({ run: CLICK(selector, nth), ready: selector });
const context = (selector: string, nth = 0) => ({ run: CONTEXT(selector, nth), ready: selector });
const typing = (text: string) => ({ run: TYPE(text), ready: "textarea[aria-label]" });
const SELECT = `{ type: "select", id: window.__surfaceGallery.botId }`;
const ON_SCREEN = (selector: string) => `[...document.querySelectorAll(${JSON.stringify(selector)})].filter((one) => [...one.getClientRects()].some((box) => box.width > 0 && box.height > 0 && box.right > 0 && box.left < innerWidth && box.bottom > 0 && box.top < innerHeight)).length`;
const POPOVER = `[role=menu], [role=listbox], [role=dialog]:not([aria-modal=true]), .popover-surface, .menu-surface, .tako-popup`;
const BOT_LIST = '[aria-label="Open bot list"]';
const GENERAL_PAGE = "[data-settings-page=general]";
const BROWSER_TAB = `{ type: "openTab", tab: { kind: "browser", botId: window.__surfaceGallery.botId } }`;
const SMALL: Record<string, Omit<Surface, "id" | "onboarding" | "scope"> & { scope?: string }> = {
  "bot-actions": { open: SELECT, ...click("[data-bot-actions]", 1), scope: POPOVER },
  "bot-context": { phoneFirst: BOT_LIST, open: SELECT, ...context("[data-sidebar-bot-row]", 1), scope: POPOVER },
  "plus-menu": { on: ["phone"], open: SELECT, ...click("[data-composer-plus]"), scope: POPOVER },
  "mention-menu": { open: SELECT, ...typing("@"), scope: POPOVER },
  "slash-menu": { open: SELECT, ...typing("/"), scope: POPOVER },
  "reaction-picker": { open: SELECT, ...click('[aria-label="Add reaction"]'), scope: POPOVER },
  "message-actions": { open: SELECT, ...click('[aria-label="Message actions"]'), scope: POPOVER },
  "context-ring": { open: SELECT, hover: "[data-context-ring]", scope: POPOVER },
  "account-menu": { phoneFirst: BOT_LIST, open: SELECT, ...click("[data-sidebar-top-row] [aria-haspopup=menu], [data-sidebar-footer] [aria-haspopup=menu]"), scope: POPOVER },
  "sidebar-search": { on: COMPUTER, shows: "[data-command-palette]", open: SELECT, ...click("[data-sidebar-search-toggle]") },
  "panel-share": { open: `{ type: "toggleSettings", open: true, section: "overview", botId: window.__surfaceGallery.botId }`, ...click("[data-panel-share]"), scope: POPOVER },
  "panel-designs": { shows: "[data-panel-tabs] [data-tab=designs][aria-selected=true]", open: `{ type: "toggleSettings", open: true, section: "overview", botId: window.__surfaceGallery.botId }`, ...click("[data-panel-tabs] [data-tab=designs]") },
  "panel-advanced": { shows: "[data-panel-tabpanel=advanced]", open: `{ type: "toggleSettings", open: true, section: "overview", botId: window.__surfaceGallery.botId }`, ...click("[data-panel-tabs] [data-tab=advanced]") },
  "panel-rename": { shows: "[data-panel-rename-input]", open: `{ type: "toggleSettings", open: true, section: "overview", botId: window.__surfaceGallery.botId }`, ...click("[data-panel-rename]") },
  "panel-avatar": { shows: "[data-panel-avatar-editor]", open: `{ type: "toggleSettings", open: true, section: "overview", botId: window.__surfaceGallery.botId }`, ...click("[data-panel-avatar]") },
  "settings-select": { phoneFirst: GENERAL_PAGE, open: `{ type: "toggleAppSettings", open: true, section: "general" }`, ...click('[data-settings-select="theme"]'), scope: POPOVER },
  "settings-sending": { phoneFirst: GENERAL_PAGE, open: `{ type: "toggleAppSettings", open: true, section: "general" }`, ...click('[aria-label="Sending while a bot works"]'), scope: POPOVER },
  "tooltip-mic": { open: SELECT, hover: "[data-voice-mic]", scope: ".ui-tooltip" },
  "toast-done": { open: SELECT, query: "card=toast-done", scope: ".ui-toast" },
  "toast-error": { open: SELECT, query: "card=toast-error", scope: ".ui-toast" },
};

const SURFACES: Surface[] = [
  ...[...SETTINGS_PANE].map(([section, pane]) => ({ id: `settings:${section}`, shows: `#settings-panel-${pane}`, ...(section === "general" ? { phoneFirst: GENERAL_PAGE } : {}), open: `{ type: "toggleAppSettings", open: true, section: "${section}" }`, scope: DIALOG_SCOPE })),
  ...Object.entries(PANEL).map(([section, shows]) => ({ id: `panel:${section}`, shows, open: `{ type: "toggleSettings", open: true, section: "${section}", botId: window.__surfaceGallery.botId }`, scope: DIALOG_SCOPE })),
  ...Object.entries(DIALOGS).map(([id, action]) => ({ id: `dialog:${id}`, open: action, scope: id === "computer" ? "#root" : DIALOG_SCOPE })),
  ...ONBOARDING.map((step) => ({ id: `onboarding:${step}`, open: null, onboarding: step, scope: "[data-welcome]" })),
  ...Object.entries(CHAT).map(([id, chat]) => ({ ...chat, id: `chat:${id}`, scope: "#root" })),
  ...Object.entries(SMALL).map(([id, small]) => ({ ...small, id: `small:${id}`, ready: small.ready ?? small.hover, scope: small.scope ?? "#root" })),
  ...["available", "downloading", "ready"].map((state) => ({ id: `card:app-update-${state}`, on: COMPUTER, shows: "[data-sidebar-spot=update]", open: null, query: `card=app-update-${state}`, scope: "[data-sidebar-footer]" })),
  { id: "dialog:connect-ai-from-chat", open: `{ type: "select", id: window.__surfaceGallery.botId }`, query: "card=connect-ai", scope: "[data-connect-ai]" },
  { id: "picker:model", open: `{ type: "toggleSettings", open: true, section: "overview", botId: window.__surfaceGallery.botId }`, run: OPEN_PICKER, ready: MODEL_TRIGGER, scope: "[data-model-picker-content]" },
  { id: "picker:model-starred", open: `{ type: "toggleSettings", open: true, section: "overview", botId: window.__surfaceGallery.botId }`, run: PICKER_STARRED, ready: MODEL_TRIGGER, hover: "[data-picker-list] [data-model-row]", scope: "[data-model-picker-content]" },
  { id: "panel:local-browser-open", open: BROWSER_TAB, query: "card=local-browser-open", scope: "[data-local-browser=live]" },
  { id: "panel:local-browser-closed", open: BROWSER_TAB, query: "card=local-browser-closed", scope: "[data-local-browser=closed]" },
].filter((surface) => !ONLY || ONLY.includes(surface.id));

(enabled ? it : it.skip)("draws every settings page, panel tab, dialog and first-run step without overlap or clipping", async () => {
  let fixture: VerificationServer | undefined;
  let preview: MountedPreview | undefined;
  let fresh: VerificationServer | undefined;
  let freshPreview: MountedPreview | undefined;
  const evidence = process.env.TAKO_GALLERY_DIR || join(process.env.TAKO_UI_EVIDENCE_DIR || join(REPO_ROOT, ".tako-scratch", "verify-evidence"), "chat-gallery");
  mkdirSync(evidence, { recursive: true });
  const report: Array<{ shot: string; opened: boolean; issues: LayoutIssue[]; probe?: unknown }> = [];
  const tabs: GalleryTab[] = [];
  const errors: string[] = [];
  const shots = VIEWPORTS.flatMap((viewport) => SKINS.flatMap((skin) => SURFACES.filter(({ on }) => !on || on.includes(viewport.id)).map((surface) => ({
    shot: `surface-${surface.id.replace(":", "-")}-${viewport.id}${skin === "grok" ? "" : `-${skin}`}`, viewport, skin, surface }))));
  try {
    const tools = await ensureUiBrowser();
    if (!tools.chrome) throw new Error("the gallery needs the pinned Chrome for Testing");
    fixture = await launchVerificationServer(process.env);
    const api = fixtureApi(fixture.info.url);
    await api("PATCH", "/api/config", { language: "en" });
    const { bots } = await api("GET", "/api/bots");
    for (const bot of bots.filter((bot: { defaultBot?: unknown }) => bot.defaultBot)) await api("PATCH", `/api/bots/${bot.id}`, { welcomed: true });
    await runControlTako(["new-bot", "--name", "Pepper", "--url", fixture.info.url]);
    // one colour and look every run, so screenshots compare (scripts/testing/visual-baseline.ts); a new bot's are picked at random
    for (const one of (await api("GET", "/api/bots")).bots) await api("PATCH", `/api/bots/${one.id}`, { color: one.name === "Pepper" ? "orange" : "silver", look: "plain", takoBody: "regular" });
    preview = await mountPreview(fixture, { entry: "/scripts/testing/surface-gallery-preview.tsx", route: "/__surface-gallery.html", title: "Surfaces gallery", logLevel: "warn", hmr: false });
    if (SURFACES.some((surface) => surface.onboarding)) {
      fresh = await launchVerificationServer(process.env);
      await fixtureApi(fresh.info.url)("PATCH", "/api/config", { language: "en" });
      freshPreview = await mountPreview(fresh, { entry: "/scripts/testing/surface-gallery-preview.tsx", route: "/__surface-gallery-fresh.html", title: "Surfaces gallery, first run", logLevel: "warn", hmr: false });
    }
    const { previewUrl } = preview;
    const freshUrl = freshPreview?.previewUrl;
    const lanes = await Promise.all(Array.from({ length: Math.min(uiLanes(), shots.length) }, async (_, n) => {
      const tab = await openGalleryTab(tools.chrome!, join(fixture!.info.dataDir, `chrome-${n}`), fixture!.info.dataDir, NOTICES);
      tabs.push(tab);
      const lane = { ...tab, current: "", touch: false };
      tab.on((method, params) => {
        if (method === "Runtime.exceptionThrown") {
          const thrown = params.exceptionDetails?.exception?.description?.split("\n")[0] ?? params.exceptionDetails?.text;
          if (!thrown?.includes(NO_HOT_RELOAD_IN_A_PREVIEW)) errors.push(`${lane.current}: ${thrown}`);
        }
        if (method === "Runtime.consoleAPICalled" && params.type === "error") {
          const text = params.args?.map((arg: any) => arg.value ?? arg.description ?? "").join(" ") ?? "";
          if (/error occurred in|Maximum update depth|Each child in a list|Encountered two children/.test(text)) errors.push(`${lane.current}: ${text.split("\n")[0]}`);
        }
      });
      return lane;
    }));

    await runLanes(shots, lanes, async (lane, { shot, viewport, skin, surface }, index) => {
      const { request, evaluate } = lane;
      if (viewport.touch && !lane.touch) { await request("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }); lane.touch = true; }
      lane.current = shot;
      await request("Emulation.setDeviceMetricsOverride", { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: viewport.touch });
      await evaluate(`try { localStorage.clear(); sessionStorage.clear(); } catch {} true`).catch(() => undefined);
      await request("Page.navigate", { url: surface.onboarding ? `${freshUrl}?onboarding=${surface.onboarding}&skin=${skin}` : `${previewUrl}?skin=${skin}${surface.query ? `&${surface.query}` : ""}` });
      await expect.poll(() => evaluate(`Boolean(window.__surfaceGallery?.ready)`).catch(() => false), { timeout: 120_000, message: `${shot} never loaded its bots` }).toBe(true);
      let opened = true;
      if (surface.onboarding) opened = await expect.poll(() => evaluate(`document.querySelector("[data-welcome]")?.getAttribute("data-welcome")`), { timeout: 15_000 }).toBe(surface.onboarding).then(() => true, () => false);
      if (surface.open) {
        await evaluate(`window.__surfaceGallery.dispatch(${surface.open}); true`);
        if (viewport.id === "phone" && surface.phoneFirst) await expect.poll(() => evaluate(CLICK(surface.phoneFirst!)), { timeout: 15_000 }).toBe(true).catch(() => undefined);
        opened = await expect.poll(() => evaluate(`document.querySelectorAll(${JSON.stringify(surface.ready ?? surface.scope)}).length > 0`), { timeout: 15_000 }).toBe(true).then(() => true, () => false);
      }
      const before = surface.scope === POPOVER ? await evaluate(ON_SCREEN(POPOVER)) as number : 0;
      if (surface.run) {
        await evaluate(`new Promise((done) => setTimeout(done, 300))`);
        opened = Boolean(await evaluate(surface.run));
      }
      if (surface.hover) {
        await evaluate(`new Promise((done) => setTimeout(done, 300))`);
        const spot = await evaluate(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(surface.hover)})].find((one) => one.getClientRects().length); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
        opened &&= Boolean(spot);
        if (spot) {
          for (const step of [40, 20, 8, 0]) await request("Input.dispatchMouseEvent", { type: "mouseMoved", x: spot.x - step, y: spot.y, pointerType: "mouse" });
          await evaluate(`new Promise((done) => setTimeout(done, 300))`);
        }
      }
      if (opened) opened = await expect.poll(() => evaluate(ON_SCREEN(surface.shows ?? surface.scope)), { timeout: 5_000 }).toBeGreaterThan(before).then(() => true, () => false);
      await expect.poll(() => evaluate(TABS_DRAWN), { timeout: 30_000, message: `${shot} kept an empty tab` }).toBe(true);
      await evaluate(`document.fonts.ready.then(() => new Promise((done) => setTimeout(done, 700)))`);
      if (surface.id.startsWith("chat:")) await expect.poll(() => evaluate(`Boolean(document.querySelector("[data-ask-card]"))`), { timeout: 10_000 }).toBe(true).catch(() => undefined);
      if (surface.id.startsWith("chat:")) await evaluate(`(() => { const s = document.querySelector(".glass-scroller"); if (s) s.scrollTop = s.scrollHeight; return new Promise((done) => setTimeout(done, 300)); })()`);
      const issues: LayoutIssue[] = opened ? await evaluate(`window.__galleryAudit({ touch: ${viewport.touch}, focus: ${viewport.id === "desktop"}, scopeSelector: ${JSON.stringify(surface.scope)} })`) : [];
      if (opened) issues.push(...await evaluate(COVER_CHECK) as LayoutIssue[]);
      const { data } = await request("Page.captureScreenshot", { format: "png" });
      writeFileSync(join(evidence, `${shot}.png`), Buffer.from(data, "base64"));
      if (process.env.TAKO_SURFACES_ENDS === "1" && opened) {
        const scrolled = await evaluate(`(() => { const scope = document.querySelector(${JSON.stringify(surface.scope)}); if (!scope) return false;
          const all = [scope, ...scope.querySelectorAll("*")].filter((one) => one.scrollHeight - one.clientHeight > 40 && /auto|scroll/.test(getComputedStyle(one).overflowY));
          const longest = all.sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight))[0];
          if (!longest) return false; longest.scrollTop = longest.scrollHeight; return true; })()`);
        if (scrolled) {
          await evaluate(`new Promise((done) => setTimeout(done, 300))`);
          writeFileSync(join(evidence, `${shot}-end.png`), Buffer.from((await request("Page.captureScreenshot", { format: "png" })).data, "base64"));
        }
      }
      const probe = process.env.TAKO_GALLERY_PROBE ? await evaluate(process.env.TAKO_GALLERY_PROBE) : undefined;
      report[index] = { shot, opened, issues, ...(probe === undefined ? {} : { probe }) };
    });
    writeFileSync(join(evidence, "surfaces-report.json"), JSON.stringify(report.filter(Boolean), null, 2));
    const hard = report.flatMap(({ shot, issues }) => issues.filter((issue) => issue.hard).map((issue) => `${shot}: ${issue.kind} ${issue.where}: ${issue.detail}`));
    expect(errors).toEqual([]);
    expect(report.filter(({ opened }) => !opened).map(({ shot }) => shot), "never opened").toEqual([]);
    expect(hard).toEqual([]);
  } finally {
    await Promise.all(tabs.map((tab) => tab.close()));
    await preview?.close();
    await freshPreview?.close();
    await fixture?.close();
    await fresh?.close();
  }
}, 1_800_000);
