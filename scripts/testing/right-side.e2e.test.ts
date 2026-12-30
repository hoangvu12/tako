import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";
import { CARD, CLOSE, COMPOSER, openDesignsApp, SURFACE, type DesignsApp } from "./designs-app.ts";

const enabled = process.env.TAKO_UI_E2E === "1";
if (!enabled) console.log("skipping the right side: set TAKO_UI_E2E=1 to run it in an isolated browser");

const evidence = process.env.TAKO_UI_EVIDENCE_DIR;
const SIDE = "[data-side-column]";
const HELPER_BOX = `${SIDE} textarea`;
const PLUS = "[data-side-plus]";
const EXPAND = "[data-side-expand]";
const NAME = "main [data-chathead-pill]";
const DOCUMENT = "d_0123456789ab";
const tab = (kind: string) => `[data-side-tab="${kind}"] [role=tab]`;

describe.skipIf(!enabled)("the right side", () => {
  let app: DesignsApp;
  let research: { id: string };
  let work: string;

  const shot = async (name: string) => { if (evidence) await app.shot(join(evidence, "right-side", `${name}.png`)); };
  const ask = (path: string, init?: object): Promise<any> => app.evaluate(`fetch(${JSON.stringify(path)}, ${JSON.stringify(init ?? {})}).then((one) => one.json())`);
  const send = (method: string, path: string, body: object) => ask(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const press = async (selector: string) => { await app.until(`document.querySelector(${JSON.stringify(selector)})`, selector); await app.settled(); await app.click(selector); await app.settled(); };
  const pressAsTheChatMoves = async (selector: string) => {
    await app.settled();
    const { x, y, width, height } = await app.box(selector);
    const at = { x: x + width / 2, y: y + height / 2, button: "left", clickCount: 1 };
    await app.request("Input.dispatchMouseEvent", { ...at, type: "mousePressed" });
    await app.evaluate(`document.querySelector("main [role=log]").closest(".overflow-y-auto").scrollBy({ top: -60, behavior: "instant" })`);
    expect((await app.box(selector)).y, "the chat moved under the press").toBeGreaterThan(y + height);
    await app.request("Input.dispatchMouseEvent", { ...at, type: "mouseReleased" });
    await app.settled();
  };
  const widthOf = async (selector: string) => Math.round((await app.box(selector)).width);
  const bring = async (kind: string) => {
    await app.evaluate(`document.querySelector('[data-side-tab="${kind}"]').scrollIntoView({ inline: "nearest" })`);
    await press(tab(kind));
  };
  const isThere = (selector: string): Promise<boolean> => app.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
  const go = async (id: string) => { await press(`[data-sidebar-bot-row="${id}"]`); };
  const tabs = (): Promise<{ all: string[]; front: string | undefined }> => app.evaluate(`(() => {
    const all = [...document.querySelectorAll("[data-side-tab]")];
    return { all: all.map((one) => one.dataset.sideTab), front: all.find((one) => one.querySelector("[aria-selected=true]"))?.dataset.sideTab };
  })()`);

  const placesOfTabs = (): Promise<string> => app.evaluate(`JSON.stringify([...document.querySelectorAll("[data-side-tab]")].map((one) => one.getBoundingClientRect().x))`);
  const tabsStandStill = () => expect.poll(async () => {
    const places = await placesOfTabs(), xs = JSON.parse(places) as number[];
    await app.evaluate("new Promise((seen) => requestAnimationFrame(() => requestAnimationFrame(seen)))");
    return places === await placesOfTabs() && xs.every((x, i) => !i || x > xs[i - 1]!);
  }, { timeout: 15_000 }).toBe(true);
  const dragInFrontOf = async (first: string, kind: string) => {
    await tabsStandStill();
    const { x, y } = await app.box(`[data-side-tab=${kind}]`), goal = (await app.box(`[data-side-tab=${first}]`)).x + 5;
    const mouse = (type: string, at: number) => app.request("Input.dispatchMouseEvent", { type, x: at, y: y + 18, button: "left", ...(type === "mouseMoved" ? { buttons: 1 } : { clickCount: 1 }) });
    await mouse("mousePressed", x + 40);
    for (let step = 1; step < 5; step++) await mouse("mouseMoved", x + 40 + ((goal - x - 40) * step) / 5);
    let at = goal;
    await expect.poll(async () => {
      await mouse("mouseMoved", at--);
      const { all } = await tabs();
      return all.indexOf(kind) < all.indexOf(first);
    }, { timeout: 15_000 }).toBe(true);
    await mouse("mouseReleased", at);
    await tabsStandStill();
  };

  const script = mkdtempSync(join(tmpdir(), "tako-right-side-"));
  const calls = join(script, "calls.json");
  const reply = join(script, "reply.txt");
  const release = join(script, "release");

  beforeAll(async () => {
    Object.assign(process.env, { FAKE_CLAUDE_TOOL_CALLS_FILE: calls, FAKE_CLAUDE_REPLY_FILE: reply, FAKE_CLAUDE_RELEASE: release });
    app = await openDesignsApp();
    const folder = join(app.dataDir, "bot-documents", app.botId);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, `${DOCUMENT}.json`), JSON.stringify({
      id: DOCUMENT, botId: app.botId, title: "What to pack", kind: "markdown", bytes: 60, createdAt: 1, updatedAt: 1, version: 1, by: "bot", history: [],
      content: "# What to pack\n\n- Rain jacket\n- Good shoes\n- Charger\n",
    }));
  }, 180_000);
  afterAll(async () => {
    writeFileSync(release, "");
    await app?.close();
    rmSync(script, { recursive: true, force: true });
  }, 60_000);

  const say = async () => {
    await app.say("document", { role: "bot", kind: "text", text: "The list is ready.", document: {
      botId: app.botId, id: DOCUMENT, title: "What to pack", kind: "markdown", bytes: 60, lines: ["What to pack", "Rain jacket"], updatedAt: 1, version: 1, change: "created",
    } });
    await app.say("helper", { role: "bot", kind: "activity", tool: { name: "opened thread #Build the trip app", ok: true }, threadRef: { botId: app.botId, threadId: work, title: "Build the trip app" } });
    await app.until(`document.querySelector('[data-thread-chip="${work}"]')`, "the helper's chip");
  };
  const load = async (look: Parameters<DesignsApp["load"]>[0] = {}) => {
    await app.load(look);
    if (!research) {
      const { bots } = await ask("/api/bots");
      research = bots.find((bot: { name: string }) => bot.name === "Research");
      const made = await send("POST", `/api/bots/${app.botId}/tasks`, { title: "Build the trip app", select: false });
      work = made.task?.threadId ?? made.threadId;
      await send("PUT", "/api/config", { features: { advancedMode: true, advancedSteps: true, showToolCalls: true } });
      await app.reload();
    }
    await say();
  };
  const openAll = async () => {
    await press(CARD);
    await press("[data-document-card]");
    await press(`[data-thread-chip="${work}"]`);
    await app.until(`document.querySelector('${HELPER_BOX}')`, "the helper's message box");
  };
  beforeEach(() => {
    app?.errors.splice(0);
    writeFileSync(release, "");
    rmSync(calls, { force: true });
  });

  it("keeps a bot's tabs, the one in front and the width, over another bot and a restart", async () => {
    await load();
    await openAll();
    await press(tab("document"));
    const left = { tabs: await tabs(), width: await widthOf(SIDE) };
    expect(left).toEqual({ tabs: { all: ["bot", "design", "document", "helper"], front: "document" }, width: 576 });
    await shot("wide-document-1440-light");
    await go(research.id);
    expect(await isThere(SIDE)).toBe(false);
    await go(app.botId);
    await app.settled();
    expect({ tabs: await tabs(), width: await widthOf(SIDE) }).toEqual(left);
    await app.reload();
    await app.settled();
    expect({ tabs: await tabs(), width: await widthOf(SIDE) }).toEqual(left);
    expect(app.errors).toEqual([]);
  }, 120_000);

  it("sends each message box's words to its own chat, with both live", async () => {
    await load();
    await press(`[data-thread-chip="${work}"]`);
    await app.until(`document.querySelector('${HELPER_BOX}')`, "the helper's message box");
    await app.click(HELPER_BOX);
    await app.type("words for the helper");
    await app.press("Enter");
    await app.click(COMPOSER);
    await app.type("words for the bot");
    await app.press("Enter");
    const says = (selector: string, words: string) => `document.querySelector(${JSON.stringify(selector)}).innerText.includes(${JSON.stringify(words)})`;
    await app.until(says(SIDE, "words for the helper"), "the helper's own message");
    await app.until(says("main", "words for the bot"), "the bot's own message");
    expect(await app.evaluate(says(SIDE, "words for the bot"))).toBe(false);
    expect(await app.evaluate(says("main", "words for the helper"))).toBe(false);
    const kept = async (thread: string) => JSON.stringify(await ask(`/api/threads/${thread}/messages`));
    const [helpers, bots] = [await kept(work), await kept(app.threadId)];
    expect([helpers.includes("words for the helper"), helpers.includes("words for the bot")]).toEqual([true, false]);
    expect([bots.includes("words for the bot"), bots.includes("words for the helper")]).toEqual([true, false]);
    await app.until(`!document.querySelector("${SIDE}").innerText.includes("Thinking") && !document.querySelector("main").innerText.includes("Thinking")`, "both answers");
    await app.settled();
    await shot("wide-helper-1440-light");
    expect(app.errors).toEqual([]);
  }, 120_000);

  it.each([["grok", 1440], ["grok-dark", 1440], ["grok", 1000], ["grok-dark", 1000]] as const)("moves and resizes nothing in %s at %i wide while tabs open, change and close", async (skin, width) => {
    await load({ skin, width });
    await press(NAME);
    const parts = { chat: "main", side: SIDE, row: "[data-side-strip]", bot: "[data-side-tab=bot]", hide: "[data-side-hide]" };
    const places = async () => Object.fromEntries(await Promise.all(Object.entries(parts).map(async ([name, selector]) => [name, await app.box(selector)])));
    const alone = await places();
    const same = async (step: string) => { expect(await places(), step).toEqual(alone); };
    await shot(`bot-alone-${width}-${skin}`);
    await press("[data-document-card]");
    await same("a document opened");
    await press(`[data-thread-chip="${work}"]`);
    await app.until(`document.querySelector('${HELPER_BOX}')`, "the helper's message box");
    await same("a helper opened");
    await press(CARD);
    await same("a design opened");
    await press(tab("bot"));
    await same("the bot in front");
    const plus = await app.box(PLUS);
    const widths = () => app.evaluate(`[...document.querySelectorAll("[data-side-tab]")].map((one) => [one.dataset.sideTab, one.getBoundingClientRect().width])`);
    const strip = await app.box(`${SIDE} [role=tablist]`);
    for (const kind of ["document", "helper", "design"]) {
      await bring(kind);
      expect((await tabs()).front).toBe(kind);
      await same(`the ${kind} in front`);
      const underThePointer = await widths();
      const pill = await app.box(`[data-side-tab="${kind}"]`);
      const cut: string[] = await app.evaluate(`[...document.querySelectorAll("[data-side-tab]")].filter((one) => { const { left, right } = one.getBoundingClientRect(); return left < ${strip.x} || right > ${strip.x + strip.width}; }).map((one) => one.dataset.sideTab)`);
      expect(cut, `the ${kind} in front is whole`).not.toContain(kind);
      const names: { shortened: string[]; roomBesideThePlus: number } = await app.evaluate(`({
        shortened: [...document.querySelectorAll("[data-side-tab] [data-tip-clipped]")].filter((one) => getComputedStyle(one).opacity === "1" && one.scrollWidth > one.clientWidth).map((one) => one.textContent),
        roomBesideThePlus: document.querySelector("[data-side-hide]").parentElement.getBoundingClientRect().left - document.querySelector("${PLUS}").getBoundingClientRect().right,
      })`);
      if (names.roomBesideThePlus > 8) expect(names.shortened, `names are whole while there is room, with the ${kind} in front`).toEqual([]);
      if (width === 1440) {
        expect(cut, `no tab is cut with the ${kind} in front`).toEqual([]);
        expect(await app.evaluate(`getComputedStyle(document.querySelector('${tab(kind)} span')).opacity`), `the ${kind} in front shows its name`).toBe("1");
      }
      await app.move(strip.x, strip.y + 200);
      expect(await widths(), `the pointer left the ${kind}`).toEqual(underThePointer);
      await app.move(pill.x + pill.width / 2, pill.y + pill.height / 2);
      expect(await app.box(PLUS), `the ${kind} in front`).toEqual(plus);
      expect(await app.evaluate(`getComputedStyle(document.querySelector('[data-side-tab="${kind}"] [data-side-close]')).opacity`), `the ${kind}'s X`).toBe("1");
    }
    await press(CLOSE);
    await same("the front one closed");
    await press(tab("bot"));
    await app.evaluate(`document.querySelector("[data-side-tab=document]").scrollIntoView({ inline: "nearest" })`);
    await press("[data-side-tab=document] [data-side-close]");
    expect(await tabs()).toEqual({ all: ["bot", "helper"], front: "bot" });
    await same("one that isn't in front closed");
    await bring("helper");
    await press(CLOSE);
    expect(await tabs()).toEqual({ all: ["bot"], front: "bot" });
    await same("the last one closed");
    expect(app.errors).toEqual([]);
  }, 120_000);

  it("keeps the width the person drags, over tabs, bots and a restart", async () => {
    await load();
    await press(CARD);
    const { x } = await app.box(SIDE);
    await app.drag({ x: x + 1, y: 500 }, { x: x - 99, y: 500 });
    await app.settled();
    const dragged = await widthOf(SIDE);
    expect(dragged).toBe(676);
    await press("[data-document-card]");
    expect(await widthOf(SIDE)).toBe(dragged);
    await press(tab("bot"));
    expect(await widthOf(SIDE)).toBe(dragged);
    await go(research.id);
    await go(app.botId);
    expect(await widthOf(SIDE)).toBe(dragged);
    await app.reload();
    await app.settled();
    expect(await widthOf(SIDE)).toBe(dragged);
    for (const kind of ["design", "document"]) {
      await press(tab(kind));
      await press(CLOSE);
    }
    expect({ tabs: (await tabs()).all, width: await widthOf(SIDE) }).toEqual({ tabs: ["bot"], width: dragged });
  }, 120_000);

  it("leaves the sidebar alone at 1440 and gives way by age in a window too small for all three", async () => {
    await load();
    const sidebar = () => widthOf("[data-sidebar]");
    const before = await sidebar();
    await openAll();
    expect(await sidebar()).toBe(before);
    await app.resize(1000, 900);
    await app.settled();
    await shot("wide-helper-1000-light");
    const at1000 = { sidebar: await sidebar(), chat: await widthOf("main"), side: await widthOf(SIDE) };
    expect(at1000.chat).toBeGreaterThanOrEqual(300);
    expect(at1000.side).toBeGreaterThanOrEqual(360);
    const [front, strip] = [await app.box(`${SIDE} [role=tab][aria-selected=true]`), await app.box(`${SIDE} [role=tablist]`)];
    expect([front.x >= strip.x, front.x + front.width <= strip.x + strip.width], "the front tab stays in view").toEqual([true, true]);
    await app.resize(860, 900);
    await app.settled();
    await shot("wide-helper-860-light");
    expect(await sidebar()).toBeLessThan(100);
    expect(await isThere(SIDE)).toBe(true);
    await app.resize(1440, 900);
    await app.settled();
    expect(await sidebar()).toBe(before);
    expect((await tabs()).front).toBe("helper");
  }, 120_000);

  it("opens a design once however often its card is clicked, and has the bot in front when the last tab closes", async () => {
    await load();
    await press(CARD);
    await press(CARD);
    expect((await tabs()).all).toEqual(["bot", "design"]);
    await shot("wide-design-1440-light");
    await press(NAME);
    expect(await isThere(SIDE)).toBe(false);
    await press(NAME);
    expect(await tabs()).toEqual({ all: ["bot", "design"], front: "design" });
    await press(CLOSE);
    expect(await tabs()).toEqual({ all: ["bot"], front: "bot" });
    expect(await isThere("#bot-panel")).toBe(true);
    await press(PLUS);
    await app.until(`document.querySelector("[data-side-offer=tasks]")`, "the last of what can be opened");
    await shot("plus-1440-light");
    expect(await app.evaluate(`[...document.querySelectorAll("[data-side-offer]")].map((one) => one.dataset.sideOffer)`)).toEqual(["design", "document", "tasks"]);
    expect(app.errors).toEqual([]);
  }, 120_000);

  it("covers the chat until Expand is pressed again, for this bot only", async () => {
    await load();
    await press(CARD);
    await press(EXPAND);
    expect(await widthOf(SIDE)).toBe(1152);
    await shot("expanded-1440-light");
    await go(research.id);
    expect(await widthOf("main")).toBe(1152);
    await go(app.botId);
    expect(await widthOf(SIDE)).toBe(1152);
    await press(EXPAND);
    expect(await widthOf(SIDE)).toBe(576);
  }, 120_000);

  it("steps through the tabs and closes the front one from the keyboard in the desktop app", async () => {
    await load();
    await app.evaluate("window.takoDesktop = {}; true");
    await openAll();
    const front = async () => (await tabs()).front;
    await app.press("Tab", "Tab", true);
    expect(await front()).toBe("bot");
    await app.press("Tab", "Tab", true);
    expect(await front()).toBe("design");
    await app.press("w", "KeyW", true);
    expect(await tabs()).toEqual({ all: ["bot", "document", "helper"], front: "bot" });
    await app.press("w", "KeyW", true);
    expect((await tabs()).all).toEqual(["bot", "document", "helper"]);
  }, 120_000);

  it("draws nothing for a design whose tab isn't in front", async () => {
    await load();
    await press(CARD);
    await app.until(`document.querySelector('${SURFACE} canvas')`, "the design's drawing");
    await press(tab("bot"));
    expect(await isThere(`${SURFACE}, [data-design-canvas]`)).toBe(false);
    await press(tab("design"));
    expect(await isThere("[data-design-canvas]")).toBe(true);
  }, 120_000);

  it("opens the browser or the computer a bot is using from the line about it, and only then", async () => {
    await load();
    const using = async (tool: string, words: string) => {
      rmSync(release, { force: true });
      writeFileSync(calls, JSON.stringify([{ name: tool, input: {}, hold: true }]));
      await app.click(COMPOSER);
      await app.type(words);
      await app.press("Enter");
      await app.until(`document.querySelector("[data-turn-opens]")`, "the line about what the bot is doing");
    };
    const finish = async () => {
      writeFileSync(release, "");
      await app.until(`!document.querySelector("[data-turn-opens]")`, "the end of the turn");
    };
    await using("mcp__browser__agent_browser_open", "look it up");
    expect(await isThere(SIDE)).toBe(false);
    await shot("browser-line-1440-light");
    await press("[data-turn-opens]");
    expect(await tabs()).toEqual({ all: ["bot", "browser"], front: "browser" });
    const plusBesideTheBrowser = await app.box(PLUS);
    await shot("wide-browser-1440-light");
    await finish();
    await press(tab("bot"));
    await using("mcp__browser__agent_browser_open", "look it up again");
    expect(await tabs()).toEqual({ all: ["bot", "browser"], front: "bot" });
    expect(await app.box(PLUS), "the + stays when the bot comes to the front").toEqual(plusBesideTheBrowser);
    await finish();
    await send("PUT", "/api/config", { vps: { sshAlias: "fixture-vps", mode: "per-bot" } });
    await send("PATCH", `/api/bots/${app.botId}/tasks/${app.threadId}`, { surface: "cloud" });
    await using("mcp__computer__screenshot", "use your computer");
    await app.resize(1440, 600);
    await pressAsTheChatMoves("[data-turn-opens]");
    await app.resize(1440, 900);
    expect(await tabs()).toEqual({ all: ["bot", "browser", "computer"], front: "computer" });
    await shot("computer-from-the-line-1440-light");
    await finish();
    await press(CLOSE);
    await send("PATCH", `/api/bots/${app.botId}/tasks/${app.threadId}`, { surface: null });
    await send("PUT", "/api/config", { vps: { sshAlias: "" } });
    rmSync(calls);
    expect(app.errors).toEqual([]);
  }, 120_000);

  it("opens a web page the bot wrote, offers it again once closed, and says when a document is gone", async () => {
    await load();
    const workspace = join(app.dataDir, "workspaces", app.botId);
    mkdirSync(workspace, { recursive: true });
    const page = join(workspace, "trip.html");
    await press("[data-document-card]");
    writeFileSync(page, "<!doctype html><h1>Two days by the river</h1>");
    writeFileSync(reply, `The page is ready: [trip.html](${page})`);
    await app.click(COMPOSER);
    await app.type("write me a page");
    await app.press("Enter");
    const opensPage = `[...document.querySelectorAll("main button")].find((one) => one.title.startsWith("Preview"))`;
    await app.until(opensPage, "the page's chip");
    rmSync(reply);
    await app.evaluate(`${opensPage}.click()`);
    await app.until(`document.querySelector("[data-file-tab] iframe")`, "the page");
    await app.settled();
    expect((await tabs()).front).toBe("file");
    expect(await isThere(EXPAND)).toBe(true);
    await shot("wide-page-1440-light");
    await press(CLOSE);
    await press(PLUS);
    await app.until(`document.querySelectorAll("[data-side-offer]").length > 1`, "what can be opened");
    expect(await app.evaluate(`[...document.querySelectorAll("[data-side-offer]")].map((one) => one.dataset.sideOffer)`)).toEqual(["file", "tasks"]);
    await shot("plus-file-1440-light");
    await press("[data-side-offer=file]");
    expect((await tabs()).all).toEqual(["bot", "document", "file"]);
    await press(tab("document"));
    const kept = join(app.dataDir, "bot-documents", app.botId, `${DOCUMENT}.json`);
    const content = readFileSync(kept);
    rmSync(kept);
    await app.reload();
    await app.settled();
    expect(await tabs()).toEqual({ all: ["bot", "document", "file"], front: "document" });
    await shot("gone-document-1440-light");
    expect(await app.evaluate(`document.querySelector("${SIDE}").innerText`)).toContain("This file was deleted.");
    writeFileSync(kept, content);
  }, 120_000);

  it("keeps the inbox in front over every bot, orders tabs by drag and closes one with the middle button", async () => {
    await load();
    await openAll();
    await dragInFrontOf("design", "helper");
    expect(await tabs()).toEqual({ all: ["bot", "helper", "design", "document"], front: "helper" });
    const design = await app.box(`[data-side-tab=design]`);
    for (const type of ["mousePressed", "mouseReleased"]) await app.request("Input.dispatchMouseEvent", { type, x: design.x + 30, y: design.y + 18, button: "middle", clickCount: 1 });
    await expect.poll(async () => (await tabs()).all).toEqual(["bot", "helper", "document"]);
    await app.evaluate(`(() => { const side = JSON.parse(localStorage.getItem("tako.rightSide.v1")); localStorage.setItem("tako.rightSide.v1", JSON.stringify({ ...side, appTabs: [{ kind: "inbox" }], appFront: "inbox" })); })()`);
    await app.reload();
    await app.settled();
    expect((await tabs()).front).toBe("inbox");
    await shot("wide-inbox-1440-light");
    await tabsStandStill();
    const [inbox, leftmost] = [await app.box("[data-side-tab=inbox]"), await app.box("[data-side-tab=helper]")];
    await app.drag({ x: inbox.x + 40, y: inbox.y + 18 }, { x: leftmost.x + 5, y: inbox.y + 18 });
    expect((await tabs()).all).toEqual(["bot", "helper", "document", "inbox"]);
    await go(research.id);
    expect(await tabs()).toEqual({ all: ["bot", "inbox"], front: "inbox" });
    const [pill, strip] = [await app.box("[data-side-tab=inbox]"), await app.box(`${SIDE} [role=tablist]`)];
    expect(pill.x + pill.width, "the inbox's tab is whole at once").toBeLessThanOrEqual(strip.x + strip.width);
    await shot("inbox-other-bot-1440-light");
    await press(NAME);
    expect(await isThere(SIDE)).toBe(false);
    expect(app.errors).toEqual([]);
  }, 120_000);

  it.each([["grok-dark", 1440, false], ["grok-dark", 1000, true]] as const)("holds in %s at %i wide", async (skin, width, reducedMotion) => {
    await load({ skin, width, reducedMotion });
    const name = (what: string) => `${what}-${width}-dark${reducedMotion ? "-less-motion" : ""}`;
    await press(NAME);
    await shot(name("bot"));
    await press(CARD);
    await shot(name("wide-design"));
    await press(`[data-thread-chip="${work}"]`);
    await app.until(`document.querySelector('${HELPER_BOX}')`, "the helper's message box");
    await expect.poll(async () => {
      const [front, strip] = [await app.box(`${SIDE} [role=tab][aria-selected=true]`), await app.box(`${SIDE} [role=tablist]`)];
      return front.x >= strip.x && front.x + front.width <= strip.x + strip.width + 1;
    }, { message: "the front tab stays in view with its close button" }).toBe(true);
    await shot(name("wide-helper"));
    await press(PLUS);
    await shot(name("plus"));
    expect(app.errors).toEqual([]);
  }, 120_000);
});
