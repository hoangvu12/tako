import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import type { PresetParts, VoicePresets, WirePreset } from "../packages/shared/voice-presets.ts";
import { STAND_IN_KEYS } from "../apps/server/voice/stand-in/call.ts";
import { startElevenLabsStandIn } from "../apps/server/voice/stand-in/elevenlabs.ts";
import { CLAUDE_THAT_USES_A_CALLS_FUNCTIONS } from "../apps/server/testing/claude-on-calls.ts";
import { launchVerificationServer } from "./control-tako.ts";
import { openHeadlessChrome } from "./testing/headless-chrome.ts";
import { fixtureApi, mountPreview, NO_HOT_RELOAD_IN_A_PREVIEW } from "./testing/preview-fixture.ts";

const { values: flags } = parseArgs({ options: {
  out: { type: "string", default: "voice-thinks-shots" },
  "run-before-page": { type: "string" },
  width: { type: "string", default: "1706" }, height: { type: "string", default: "1010" },
  "phone-app": { type: "boolean", default: false },
  tried: { type: "boolean", default: false },
  "service-list": { type: "boolean", default: false },
} });
const shots = resolve(flags.out);
const narrow = Number(flags.width) < 600;
const WINDOW = narrow ? { width: Number(flags.width), height: 844, deviceScaleFactor: 2, mobile: true } : { width: Number(flags.width), height: Number(flags.height), deviceScaleFactor: 1.5, mobile: false };
const report: Record<string, unknown> = {};
const wrong: string[] = [];
const closers: Array<() => Promise<void>> = [];
process.env.TAKO_TEST_SERVER_ENTRY = fileURLToPath(new URL("./testing/server-on-this-computer-only.ts", import.meta.url));

const elevenLabs = await startElevenLabsStandIn();
const savedKeyCheck = createServer((req, res) => {
  void fetch(`${elevenLabs.env.TAKO_ELEVENLABS_CALLS_API!}${req.url}`, { headers: { "xi-api-key": String(req.headers["xi-api-key"]) } })
    .then(async (found) => { res.writeHead(found.status, { "content-type": "application/json" }); res.end(await found.text()); });
});
await new Promise<void>((listening) => savedKeyCheck.listen(0, "127.0.0.1", listening));
closers.push(elevenLabs.stop, () => new Promise((closed) => { savedKeyCheck.closeAllConnections(); savedKeyCheck.close(() => closed()); }));

const fixture = await launchVerificationServer({ ...process.env, ...CLAUDE_THAT_USES_A_CALLS_FUNCTIONS, ...elevenLabs.env, TAKO_ELEVENLABS_API: `http://127.0.0.1:${(savedKeyCheck.address() as AddressInfo).port}` }, undefined, undefined, undefined, undefined, flags.tried ? ["codex", "copilot"] : ["codex", "cursorLogin"]);

try {
  const api = fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } });
  const presets = async () => await api("GET", "/api/voice/presets") as VoicePresets;
  const own = async (id: string) => (await presets()).own.find((one) => one.id === id)!;
  const add = async (name: string, parts: PresetParts) => (await api("POST", "/api/voice/presets", { name, parts }) as WirePreset).id;
  const botModels = async () => JSON.stringify(((await api("GET", "/api/bots") as { bots: Array<{ id: string; modelSelection: unknown }> }).bots ?? []).map(({ id, modelSelection }) => [id, modelSelection]));
  const { instances } = await api("GET", "/api/instances") as { instances: Array<{ instanceId: string; driverKind: string; models: { options: unknown[] } }> };
  report.ais = instances.map(({ instanceId, driverKind, models }) => ({ instanceId, driverKind, models: models.options.length }));
  const botsBefore = await botModels();
  report.bots = JSON.parse(botsBefore).length;

  const preview = await mountPreview(fixture, { entry: "/scripts/testing/voice-preset-preview.tsx", route: "/__voice-preset.html", title: "Voice", logLevel: "warn", hmr: false, extraRoutes: [] });
  closers.push(preview.close);
  mkdirSync(shots, { recursive: true });
  const profile = mkdtempSync(join(tmpdir(), "tako-voice-thinks-chrome-"));
  // Chrome 131 on Linux refuses to start as root with its sandbox on
  const page = await openHeadlessChrome(profile, process.getuid?.() === 0 ? ["--no-sandbox"] : []);
  try {
    await page.send("Emulation.setDeviceMetricsOverride", WINDOW);
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
    await page.send("Page.enable");
    if (flags["run-before-page"]) await page.send("Page.addScriptToEvaluateOnNewDocument", { source: readFileSync(flags["run-before-page"], "utf8") });
    const errors: string[] = [];
    page.on("Runtime.exceptionThrown", (params) => {
      const said: string = params.exceptionDetails?.exception?.description?.split("\n")[0] ?? params.exceptionDetails?.text ?? "error";
      if (!said.includes(NO_HOT_RELOAD_IN_A_PREVIEW)) errors.push(said);
    });
    if (flags["phone-app"]) {
      const phoneSheetStyles = JSON.stringify(readFileSync(fileURLToPath(new URL("../apps/web/src/mobile/sheets/sheets.css", import.meta.url)), "utf8"));
      await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `new MutationObserver((_, watching) => {
        if (!document.documentElement) return;
        document.documentElement.dataset.mobileApp = "1";
        document.documentElement.appendChild(document.createElement("style")).textContent = ${phoneSheetStyles};
        watching.disconnect();
      }).observe(document, { childList: true });` });
    }
    await page.send("Runtime.enable");

    const MENU = "[data-model-picker-content]";
    const BUTTON = "[data-voice-thinks-picker]";
    const open = async (preset: string) => {
      await page.send("Page.navigate", { url: "about:blank" });
      await page.send("Page.navigate", { url: `${preview.previewUrl}?skin=grok-dark&language=en&answers=server&preset=${preset}` });
      if (flags["phone-app"]) {
        try {
          await page.until(`document.querySelector('[data-voice-preset="${preset}"]')`, 40_000);
        } catch (cause) {
          writeFileSync(join(shots, "phone-app-never-reached-the-preset-list.png"), await page.capture());
          throw cause;
        }
        await delay(900);
        await page.evaluate(`document.querySelector('[data-voice-preset="${preset}"]').click()`);
      }
      try {
        await page.until(`document.querySelector("[data-preview-ready]") && document.querySelector(${JSON.stringify(BUTTON)})`, flags["phone-app"] ? 20_000 : 90_000);
      } catch (cause) {
        writeFileSync(join(shots, "never-reached-the-thinks-row.png"), await page.capture());
        console.log(await page.evaluate(`JSON.stringify({ parts: [...document.querySelectorAll("[data-voice-part]")].map((el) => el.textContent), page: document.querySelector("[data-voice-page]")?.textContent ?? null, presets: [...document.querySelectorAll("[data-voice-preset]")].map((el) => el.dataset.voicePreset) })`));
        throw cause;
      }
      await delay(1200);
    };
    const middleOf = async (selector: string, text?: string): Promise<{ x: number; y: number }> => {
      const at = await page.evaluate(`(() => {
        const all = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((one) => one.getClientRects().length);
        const el = ${text === undefined ? "all[0]" : `all.find((one) => (one.getAttribute("aria-label") ?? one.textContent.trim()) === ${JSON.stringify(text)})`};
        if (!el) return null;
        el.scrollIntoView({ block: "nearest" });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      if (!at) throw new Error(`nothing to press: ${selector}${text ? ` "${text}"` : ""}`);
      return at;
    };
    const mouse = async (selector: string, text?: string) => {
      const at = await middleOf(selector, text);
      if (narrow) {
        await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
        await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else {
        await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
        await page.send("Input.dispatchMouseEvent", { type: "mousePressed", ...at, button: "left", clickCount: 1 });
        await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...at, button: "left", clickCount: 1 });
      }
      await delay(900);
    };
    const key = async (name: string, windowsVirtualKeyCode?: number) => {
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code: name, windowsVirtualKeyCode });
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode });
      await delay(400);
    };
    const SEEN = `JSON.stringify((() => {
      const menu = [...document.querySelectorAll(${JSON.stringify(MENU)})].at(-1);
      const row = document.querySelector('[data-voice-part="thinks"]');
      return {
        thinks: row?.textContent ?? null,
        button: document.querySelector(${JSON.stringify(BUTTON)})?.textContent ?? null,
        expanded: document.querySelector(${JSON.stringify(BUTTON)})?.getAttribute("aria-expanded") ?? null,
        settingsOpen: Boolean(document.querySelector("[data-voice-page]")),
        focus: document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent?.trim().slice(0, 60) ?? null,
        menu: menu && menu.getClientRects().length ? {
          tab: menu.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("aria-label") ?? null,
          tabs: [...menu.querySelectorAll('[role="tab"]')].map((el) => el.getAttribute("aria-label")),
          list: menu.querySelector("[data-picker-list]").innerText,
          rows: [...menu.querySelectorAll("[data-picker-list] button[data-menu-row]")].map((el) => ({ says: el.getAttribute("aria-label") ?? el.textContent.trim(), picked: el.getAttribute("aria-pressed") === "true" })),
          search: Boolean(menu.querySelector("[data-menu-search]")),
          signIn: Boolean(menu.querySelector("[data-picker-sign-in]")),
          thinking: menu.querySelector("[data-picker-thinking-name]")?.textContent ?? null,
          readsAgain: Boolean(menu.querySelector("[data-thinks-own-models-again]")),
          ...(() => {
            const r = menu.getBoundingClientRect(), button = document.querySelector(${JSON.stringify(BUTTON)}).getBoundingClientRect(), row = menu.querySelector("[data-picker-list]").getBoundingClientRect();
            const head = document.querySelector("[data-voice-page] h1, [data-voice-page] h2, [data-voice-page] h3")?.getBoundingClientRect();
            return {
              onScreen: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, opensDown: r.top >= button.bottom, listHeight: Math.round(row.height),
              coversHead: Boolean(head) && r.left < head.right && r.right > head.left && r.top < head.bottom && r.bottom > head.top,
            };
          })(),
        } : null,
        sideways: document.documentElement.scrollWidth > innerWidth,
      };
    })())`;
    const save = async (name: string) => {
      const seen = JSON.parse(await page.evaluate(SEEN));
      report[name] = seen;
      writeFileSync(join(shots, `${name}.png`), await page.capture());
      console.log(join(shots, `${name}.png`));
      if (seen.sideways) wrong.push(`${name}: the page scrolls sideways`);
      if (seen.menu && !seen.menu.onScreen) wrong.push(`${name}: the picker reaches outside the screen`);
      if (seen.menu?.coversHead) wrong.push(`${name}: the picker covers the page's head`);
      return seen;
    };
    const look = async () => JSON.parse(await page.evaluate(SEEN));
    const FAKE_THAT_ANSWERS_ON_CALLS = "claude", FAKE_THAT_USES_NO_FUNCTIONS = "codex";
    const showAi = async (instanceId: string) => {
      const tab = await page.evaluate(`[...document.querySelectorAll(${JSON.stringify(`${MENU} [data-picker-tab]`)})].map((el) => el.dataset.pickerTab).find((id) => id === ${JSON.stringify(instanceId)} || id.split(/[:|]/).includes(${JSON.stringify(instanceId)}))`);
      if (!tab) throw new Error(`the picker has no tab for ${instanceId}: ${await page.evaluate(`JSON.stringify([...document.querySelectorAll(${JSON.stringify(`${MENU} [data-picker-tab]`)})].map((el) => el.dataset.pickerTab))`)}`);
      await mouse(`${MENU} [data-picker-tab="${tab}"]`);
    };
    const pickModelOf = async (instanceId: string): Promise<string> => {
      await showAi(instanceId);
      const row = (await look()).menu.rows.filter(({ picked }: { picked: boolean }) => !picked).at(-1)?.says;
      if (!row) throw new Error(`${instanceId} lists no other model`);
      await mouse(`${MENU} [data-picker-list] button[data-menu-row]`, row);
      return row;
    };

    if (flags["service-list"]) {
      await api("PUT", "/api/config", { tts: { key: STAND_IN_KEYS.good } });
      const ANSWERING = "/api/voice/services/elevenlabs/models/answering";
      const listed = await api("GET", ANSWERING) as { models: Array<{ id: string; name: string }>; recommended: string };
      const how: Record<string, string> = {};
      const answerInTheBrowser = async (answer: object) => {
        page.on("Fetch.requestPaused", (paused) => void page.send("Fetch.fulfillRequest", {
          requestId: paused.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(JSON.stringify(answer)).toString("base64"),
        }));
        await page.send("Fetch.enable", { patterns: [{ urlPattern: `*${ANSWERING}*`, requestStage: "Request" }] });
      };
      const saidInTheList = async () => await page.evaluate(`[...document.querySelectorAll(${JSON.stringify(`${MENU} [role="alert"]`)})].map((el) => el.textContent)`) as string[];

      const RETIRED = "model-the-service-retired";
      const old = await add("Calls with an old model", { hears: { from: "elevenlabs" }, thinks: { by: "service", service: "elevenlabs", model: RETIRED }, speaks: { from: "elevenlabs" } }).catch((cause: Error) => cause);
      const ofOld = typeof old === "string" ? old : await add("Calls with an old model", { hears: { from: "elevenlabs" }, thinks: { by: "service", service: "elevenlabs" }, speaks: { from: "elevenlabs" } });
      how.noLongerOffered = typeof old === "string" ? "the fixture server holds a preset whose saved model its ElevenLabs stand-in does not list" : `the server refused to save a model it does not list (${old.message}), so the page is given a preset that names one: the preset list is answered in the browser`;
      if (typeof old !== "string") {
        const all = await presets();
        page.on("Fetch.requestPaused", (paused) => { if (paused.request.url.endsWith("/api/voice/presets")) void page.send("Fetch.fulfillRequest", {
          requestId: paused.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }],
          body: Buffer.from(JSON.stringify({ ...all, own: all.own.map((one) => one.id === ofOld ? { ...one, parts: { ...one.parts, thinks: { by: "service", service: "elevenlabs", model: RETIRED } } } : one) })).toString("base64"),
        }); });
        await page.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/voice/presets", requestStage: "Request" }] });
      }
      await open(ofOld);
      await mouse(BUTTON);
      const dropped = await save("35-service-first-no-longer-offered");
      report.noLongerOffered = { says: await saidInTheList(), ticked: dropped.menu?.rows.filter((row: { picked: boolean }) => row.picked).map((row: { says: string }) => row.says) };
      if (!(report.noLongerOffered as { says: string[] }).says.some((says) => says.includes("is no longer offered"))) wrong.push(`with a saved model the service dropped the list says ${JSON.stringify(report.noLongerOffered)}`);
      await page.send("Fetch.disable");

      await elevenLabs.stop();
      const whole = await add("ElevenLabs calls", { hears: { from: "elevenlabs" }, thinks: { by: "service", service: "elevenlabs" }, speaks: { from: "elevenlabs" } });
      await open(whole);
      await mouse(BUTTON);
      how.listNotRead = "the ElevenLabs stand-in is stopped, so the fixture server cannot read its list";
      if (!(await saidInTheList()).some((says) => says.startsWith("Couldn't load the model list"))) {
        how.listNotRead = "stopping the ElevenLabs stand-in left the server answering its last read, so the browser is given the server's own answer marked as not read";
        await answerInTheBrowser({ models: listed.models.filter(({ id }) => id === listed.recommended), recommended: listed.recommended, picked: null, inUse: listed.recommended, trouble: "network" });
        await open(whole);
        await mouse(BUTTON);
      }
      const unread = await save("35-service-first-list-not-read");
      report.listNotRead = { says: await saidInTheList(), rows: unread.menu?.rows.map((row: { says: string }) => row.says).slice(0, 4) };
      if (!(report.listNotRead as { says: string[] }).says.some((says) => says.startsWith("Couldn't load the model list"))) wrong.push(`with the service's list unread the picker says ${JSON.stringify(report.listNotRead)}`);
      if (!unread.menu?.readsAgain || unread.menu.rows.some((row: { says: string }) => row.says === "Try again")) wrong.push("with the service's list unread the picker has no Try again beside the reason, or draws it as a model's row");
      if (!unread.menu?.search) wrong.push("with the service's list unread the picker has no search field");
      report.how = how;
      report.errors = errors;
      throw new Error("TRIED_SCENES_ONLY");
    }

    if (flags.tried) {
      const tried = await add("Daily calls", { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "elevenlabs" } });
      await api("PUT", "/api/config", { tts: { key: STAND_IN_KEYS.good } });
      report.offers = (await api("GET", "/api/voice/parts") as { thinks: unknown }).thinks;
      await open(tried);
      const before = JSON.parse(await page.evaluate(SEEN));
      await mouse(BUTTON);
      await showAi("githubCopilot");
      const notOnCalls = await save("tried-a-program-that-cannot-be-used-on-calls");
      report.notOnCalls = await page.evaluate(`[...document.querySelectorAll(${JSON.stringify(`${MENU} p`)})].map((el) => el.textContent)`);
      if (!(report.notOnCalls as string[]).some((says) => says.startsWith("Not available for calls yet"))) wrong.push(`the picker gives no reason for the program that can't be used on calls: ${JSON.stringify(notOnCalls.menu?.list)}`);
      const HELD_MS = 3000;
      page.on("Fetch.requestPaused", (paused) => void delay(HELD_MS).then(() => page.send("Fetch.continueRequest", { requestId: paused.requestId })));
      await page.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/voice/presets/*", requestStage: "Request" }] });
      report.heldSave = `each save is held ${HELD_MS} ms in the browser before it reaches the server: the fake AIs answer a try in under a second`;
      const tries: Array<{ model: string; waiting: unknown; after: unknown; saved: unknown }> = [];
      if (notOnCalls.menu?.rows.length) wrong.push(`the program that can't be used on calls offers ${JSON.stringify(notOnCalls.menu.rows)}`);
      for (const ai of [FAKE_THAT_ANSWERS_ON_CALLS, FAKE_THAT_USES_NO_FUNCTIONS]) {
        if (!(await look()).menu) await mouse(BUTTON);
        await showAi(ai);
        const model: string = (await look()).menu.rows.filter(({ picked }: { picked: boolean }) => !picked).at(-1).says;
        const at = await middleOf(`${MENU} [data-picker-list] button[data-menu-row]`, model);
        const press = narrow
          ? [page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] }), page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })]
          : [page.send("Input.dispatchMouseEvent", { type: "mousePressed", ...at, button: "left", clickCount: 1 }), page.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...at, button: "left", clickCount: 1 })];
        await Promise.all(press);
        await page.until(`document.querySelector(${JSON.stringify(BUTTON)})?.getAttribute("aria-busy") === "true"`, 5_000).catch(() => {});
        await delay(1200);
        const busy = await page.evaluate(`document.querySelector(${JSON.stringify(BUTTON)})?.getAttribute("aria-busy")`);
        const listStillDrawn = await page.evaluate(`Boolean(document.querySelector(${JSON.stringify(MENU)}))`);
        if (busy !== "true") wrong.push(`"${model}" was not waiting 1.2 s after the pick`);
        if (busy === "true" && listStillDrawn) wrong.push(`while "${model}" is tried the closed list is still drawn`);
        const waiting = await save(`tried-waiting-${tries.length}`);
        await page.until(`document.querySelector(${JSON.stringify(BUTTON)})?.getAttribute("aria-busy") !== "true"`, 60_000);
        await delay(800);
        const after = await save(`tried-after-${tries.length}`);
        tries.push({ model, waiting: { busy, listStillDrawn, button: waiting.button, thinks: waiting.thinks }, after: { button: after.button, thinks: after.thinks }, saved: (await own(tried)).parts });
      }
      await page.send("Fetch.disable");
      report.tries = tries;
      report.before = before.button;
      report.errors = errors;
      throw new Error("TRIED_SCENES_ONLY");
    }

    const mixed = await add("Daily calls", { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } });
    report.unpicked = (await own(mixed)).thinksUnpicked ?? null;
    await open(mixed);
    const closed = await save("34-own-preset-nothing-picked");
    if (!closed.button) wrong.push("with nothing picked the Thinks row names no model");
    await mouse(BUTTON);
    const list = await save("34-thinks-list-open");
    if (!list.menu) wrong.push("the mouse did not open the picker from the Thinks row");
    if (!list.menu?.opensDown) wrong.push("the picker does not open downward from the Thinks row");
    if ((list.menu?.listHeight ?? 0) < 90) wrong.push(`the picker leaves ${list.menu?.listHeight} px for its models`);
    for (const ai of ["OpenAI", "Cursor", "Claude"]) if (!list.menu?.tabs.includes(ai)) wrong.push(`the picker has the tabs ${JSON.stringify(list.menu?.tabs)}, none for ${ai}`);
    await showAi("cursor");
    const signedOut = await save("12-thinks-list-an-ai-not-signed-in");
    if (!/sign/i.test(signedOut.menu?.list ?? "") && !signedOut.menu?.signIn) wrong.push(`the tab of the AI that is not signed in says ${JSON.stringify(signedOut.menu?.list)}`);
    const pickedName = await pickModelOf(FAKE_THAT_ANSWERS_ON_CALLS);
    await delay(1500);
    const afterPick = await save("34-after-a-pick");
    const saved = (await own(mixed)).parts;
    report.savedAfterPick = saved;
    if ("live" in saved || saved.thinks.by !== "tako" || !saved.thinks.pick) wrong.push(`after picking "${pickedName}" the server holds ${JSON.stringify(saved)}`);
    if (!afterPick.button?.includes((await own(mixed)).models.thinks ?? "?")) wrong.push(`after picking "${pickedName}" the row says "${afterPick.button}" and the server names "${(await own(mixed)).models.thinks}"`);
    if (afterPick.menu || afterPick.expanded !== "false") wrong.push("the picker stayed open after a pick");
    if (!narrow && !afterPick.focus?.startsWith("Thinks: ")) wrong.push(`after a pick the keyboard is on "${afterPick.focus}", not back on the Thinks button`);

    await open(mixed);
    const reopened = await save("34-after-a-pick-reopened-page");
    if (reopened.button !== afterPick.button) wrong.push(`after opening the page again the row says "${reopened.button}", before "${afterPick.button}"`);

    if (!narrow) {
      await page.evaluate(`document.querySelector(${JSON.stringify(BUTTON)}).focus()`);
      await key("ArrowDown");
      await delay(700);
      const byKeys = await save("34-thinks-list-opened-by-keyboard");
      if (!byKeys.menu) wrong.push("Arrow down on the Thinks button did not open the picker");
      await key("ArrowDown");
      await key("ArrowDown");
      report.keyboardFocusAfterTwoArrows = JSON.parse(await page.evaluate(SEEN)).focus;
      await key("Escape");
      await delay(700);
      const escaped = JSON.parse(await page.evaluate(SEEN));
      report.afterEscape = escaped;
      if (escaped.menu || !escaped.settingsOpen) wrong.push(`Escape in the picker left the picker ${escaped.menu ? "open" : "closed"} and Settings ${escaped.settingsOpen ? "open" : "closed"}`);

      await mouse(BUTTON);
      const LEVELS = `${MENU} [data-picker-thinking="levels"] input[type="range"]`;
      if (!await page.evaluate(`Boolean(document.querySelector(${JSON.stringify(LEVELS)}))`)) throw new Error("the picked model has no thinking slider");
      await page.evaluate(`document.querySelector(${JSON.stringify(LEVELS)}).focus()`);
      await key("ArrowRight", 39);
      await key("ArrowRight", 39);
      await delay(1200);
      const withLevel = await save("34-after-a-thinking-level");
      const now = (await own(mixed)).parts;
      report.savedAfterLevel = now;
      if (!withLevel.menu) wrong.push("the picker closed when the thinking level changed");
      if ("live" in now || now.thinks.by !== "tako" || !now.thinks.pick?.effort) wrong.push(`after moving the thinking slider the server holds ${JSON.stringify(now)}`);
      if (!withLevel.button?.includes(" · ")) wrong.push(`with a thinking level the row says "${withLevel.button}"`);
      const FAST = `${MENU} [data-picker-fast]`;
      report.fastOffered = await page.evaluate(`Boolean(document.querySelector(${JSON.stringify(FAST)}))`);
      if (report.fastOffered) {
        await mouse(FAST);
        await save("34-with-fast-mode");
        const fast = (await own(mixed)).parts;
        if ("live" in fast || fast.thinks.by !== "tako" || !fast.thinks.pick?.fastMode) wrong.push(`with fast mode on the server holds ${JSON.stringify(fast)}`);
      }
      await key("Escape");
    }

    await api("PUT", "/api/config", { tts: { key: STAND_IN_KEYS.good } });
    const whole = await add("ElevenLabs calls", { hears: { from: "elevenlabs" }, thinks: { by: "service", service: "elevenlabs" }, speaks: { from: "elevenlabs" } });
    await open(whole);
    await save("35-own-elevenlabs-preset");
    await mouse(BUTTON);
    const inService = await save("35-thinks-list-open-in-elevenlabs-preset");
    if (!inService.menu?.list.startsWith("From ElevenLabs")) wrong.push(`inside the ElevenLabs preset the picker opens on ${JSON.stringify(inService.menu?.list)}`);
    if (!inService.menu?.search) wrong.push("inside the ElevenLabs preset the picker has no search field above the service's models");
    const itsOwn = inService.menu?.rows.find((row: { picked: boolean }) => !row.picked)?.says;
    await mouse(`${MENU} button[data-thinks-own-model]:not([aria-pressed="true"])`);
    await delay(1500);
    const ownModel = await save("35-after-picking-one-of-elevenlabs-own");
    const service = (await own(whole)).parts;
    report.savedAfterOwnModel = service;
    if ("live" in service || service.thinks.by !== "service" || !service.thinks.model) wrong.push(`after picking ElevenLabs' own "${itsOwn}" the server holds ${JSON.stringify(service)}`);
    if (ownModel.button !== itsOwn) wrong.push(`after picking ElevenLabs' own "${itsOwn}" the row says "${ownModel.button}"`);
    await mouse(BUTTON);
    const leaving = await pickModelOf(FAKE_THAT_ANSWERS_ON_CALLS);
    await delay(1500);
    const leftPage = await save("35-after-picking-a-tako-model");
    if (!narrow && !leftPage.focus?.startsWith("Thinks: ")) wrong.push(`after leaving the service's own models the keyboard is on "${leftPage.focus}"`);
    const left = await own(whole);
    report.savedAfterLeaving = { parts: left.parts, runs: left.runs };
    if ("live" in left.parts || left.parts.thinks.by !== "tako" || left.runs !== "in-tako") wrong.push(`after picking "${leaving}" in the ElevenLabs preset the server holds ${JSON.stringify(left.parts)}, runs ${left.runs}`);

    const leaves = await add("Calls that leave ElevenLabs", { hears: { from: "elevenlabs" }, thinks: { by: "service", service: "elevenlabs" }, speaks: { from: "elevenlabs" } });
    await open(leaves);
    await mouse('[data-voice-part-list="speaks"]');
    const SPEAKS_ROWS = "[data-voice-part-list-open]:not([data-closed]) [data-voice-part-list-row]";
    const offeredToSpeak: string[] = await page.evaluate(`[...document.querySelectorAll(${JSON.stringify(SPEAKS_ROWS)})].map((el) => el.textContent.trim())`);
    const onThisComputer = offeredToSpeak.find((says) => says.includes("Kokoro"));
    if (!onThisComputer) throw new Error(`the Speaks list offers ${JSON.stringify(offeredToSpeak)}`);
    await mouse(SPEAKS_ROWS, onThisComputer);
    await delay(1500);
    const was = await save("35-was-line-after-speaks-left-elevenlabs");
    report.wasLine = { row: was.thinks, parts: (await own(leaves)).parts };
    if (!/Was .+, which only runs inside ElevenLabs\./.test(was.thinks ?? "")) wrong.push(`after Speaks left ElevenLabs the Thinks row says "${was.thinks}"`);

    const inUse = await add("Calls in use", { hears: { from: "elevenlabs" }, thinks: { by: "service", service: "elevenlabs" }, speaks: { from: "elevenlabs" } });
    await api("PUT", "/api/voice/presets/in-use", { id: inUse });
    await open(inUse);
    await mouse(BUTTON);
    await pickModelOf(FAKE_THAT_ANSWERS_ON_CALLS);
    await delay(1500);
    const mixedInUse = await save("35-a-tako-model-in-the-preset-in-use");
    const usedNow = await own(inUse);
    report.mixInUse = { row: mixedInUse.thinks, parts: usedNow.parts, runs: usedNow.runs, inUse: (await presets()).inUse === inUse };
    if ("live" in usedNow.parts || usedNow.parts.thinks.by !== "tako" || usedNow.runs !== "in-tako" || (await presets()).inUse !== inUse) wrong.push(`a model of the person's own picked in the preset in use left ${JSON.stringify(report.mixInUse)}`);

    const elsewhere = await add("From my other computer", { hears: { from: "local" }, thinks: { by: "tako", pick: { instanceId: "not-on-this-computer", engine: "piAgent", model: "model-of-an-ai-not-here" } }, speaks: { from: "local" } });
    await open(elsewhere);
    const noAi = await save("12-no-ai-for-the-picked-model");
    report.noAi = { row: noAi.thinks, needs: (await own(elsewhere)).needs };
    if (!/can't think right now/.test(noAi.thinks ?? "")) wrong.push(`with the picked AI missing here the row says "${noAi.thinks}"`);
    await mouse(BUTTON);
    await save("12-no-ai-thinks-list-open");
    await pickModelOf(FAKE_THAT_ANSWERS_ON_CALLS);
    await delay(1500);
    const cured = await save("12-no-ai-after-a-pick");
    if (/can't think right now|No AI is signed in/.test(cured.thinks ?? "")) wrong.push(`after picking a model that is here the row still says "${cured.thinks}"`);

    if (!flags["phone-app"]) {
      const builtIn = (await presets()).builtIn.find((one) => !("live" in one.parts) && one.parts.thinks.by === "service" && one.parts.thinks.service === "elevenlabs")!;
      const THINKS_OF_BUILT_IN = '[data-voice-part="thinks"] button';
      await page.send("Page.navigate", { url: "about:blank" });
      await page.send("Page.navigate", { url: `${preview.previewUrl}?skin=grok-dark&language=en&answers=server&preset=${builtIn.id}` });
      await page.until(`document.querySelector("[data-preview-ready]") && document.querySelector(${JSON.stringify(THINKS_OF_BUILT_IN)})`, 90_000);
      await delay(1200);
      await mouse(THINKS_OF_BUILT_IN);
      const inBuiltIn = await save("35-built-in-elevenlabs-thinks-list-open");
      if (!inBuiltIn.menu?.list.startsWith("From ElevenLabs")) wrong.push(`the built-in ElevenLabs preset's Thinks row opened ${JSON.stringify(inBuiltIn.menu)}`);
      await showAi(FAKE_THAT_ANSWERS_ON_CALLS);
      const leaves = await save("35-built-in-elevenlabs-another-ai");
      if (!leaves.menu?.list.includes("Leaves the ElevenLabs preset")) wrong.push(`another AI in the built-in ElevenLabs preset does not say that it leaves: ${JSON.stringify(leaves.menu?.list)}`);
      await key("Escape");
    }

    const botsAfter = await botModels();
    if (botsAfter !== botsBefore) wrong.push(`a bot's model changed: before ${botsBefore}, after ${botsAfter}`);
    report.errors = errors;
    if (errors.length) wrong.push(`the page threw: ${errors.join(" | ")}`);
  } catch (cause) {
    if (!(cause instanceof Error) || cause.message !== "TRIED_SCENES_ONLY") throw cause;
  } finally {
    await page.close();
    rmSync(profile, { recursive: true, force: true });
  }
  report.wrong = wrong;
  writeFileSync(join(shots, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ wrong }, null, 2));
  if (wrong.length) process.exitCode = 1;
} finally {
  for (const close of closers) await close().catch(() => {});
  await fixture.close();
}
