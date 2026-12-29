import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { tabId, type SideTab } from "@/components/organisms/right-side/tab-kinds";
import { noteDeviceFacts } from "@/lib/device-facts";
import { emptyRightSide, frontId, frontTab, NEW_PAGE, openTabs, savedRightSide, savedSideWidth, saveRightSide, sideExpanded, sideShown } from "./right-side";
import { initialState, reducer, type Action, type AppState, type Bot } from "./store";

const bot = (id: string) => ({ id, name: id, threadId: `${id}-main`, tasks: [], messages: [] }) as unknown as Bot;
const design: SideTab = { kind: "design", botId: "ada", designId: "d1", name: "Checkout" };
const page: SideTab = { kind: "document", botId: "ada", documentId: "p1", name: "Plan" };
const helper: SideTab = { kind: "helper", botId: "bo", threadId: "work", name: "Audit" };
const inbox: SideTab = { kind: "inbox" };
const tasks: SideTab = { kind: "tasks" };
const screen: SideTab = { kind: "screen", deviceId: "studio", name: "Studio" };

const start: AppState = { ...initialState, bots: [bot("ada"), bot("bo")], selectedId: "ada", rightSide: emptyRightSide };
const after = (state: AppState, ...actions: Action[]) => actions.reduce(reducer, state);
const open = (tab: SideTab): Action => ({ type: "openTab", tab });
const go = (id: string): Action => ({ type: "select", id });
const close = (tab: SideTab): Action => ({ type: "closeTab", id: tabId(tab) });

const side = (state: AppState) => ({
  tabs: openTabs(state.rightSide!, state.selectedId).map((tab) => tab.kind),
  front: frontTab(state.rightSide!, state.selectedId)?.kind,
  shown: sideShown(state.rightSide!, state.selectedId),
});

describe("the right side", () => {
  it("keeps each bot's tabs and the one in front while the person is with another bot", () => {
    const left = after(start, open(design), open(page), open(helper), { type: "frontTab", id: tabId(page) });
    expect(side(left)).toEqual({ tabs: ["bot", "design", "document", "helper"], front: "document", shown: true });
    const elsewhere = after(left, go("bo"));
    expect(side(elsewhere)).toMatchObject({ tabs: ["bot"], shown: false });
    expect(side(after(elsewhere, go("ada")))).toEqual(side(left));
  });

  it("opens a thing once, however often its card is clicked", () => {
    expect(side(after(start, open(design), open(page), open(design)))).toMatchObject({ tabs: ["bot", "design", "document"], front: "design" });
  });

  it("opens a routine beside its bot's chat from wherever it is named, and brings its tab to the front the next time", () => {
    const routines = [{ id: "r1", botId: "bo", name: "Morning summary" }] as unknown as AppState["routines"];
    const opened = after({ ...start, routines, activeView: "files" }, { type: "openRoutine", routineId: "r1" });
    expect(opened).toMatchObject({ selectedId: "bo", activeView: "chat" });
    expect(side(opened)).toEqual({ tabs: ["bot", "routine"], front: "routine", shown: true });
    expect(side(after(opened, open(helper), { type: "openRoutine", routineId: "r1", botId: "bo" }))).toEqual({ tabs: ["bot", "routine", "helper"], front: "routine", shown: true });
    expect(after(start, { type: "openRoutine", routineId: "gone" })).toBe(start);
    expect(after(start, { type: "openRoutine", routineId: "r1", botId: "deleted" })).toBe(start);
  });

  it("opens an archived bot's routine too, but none of a bot that moved to another device", () => {
    const archived = (extra: Partial<Bot>) => ({ ...start, bots: [bot("ada"), { ...bot("bo"), hidden: true, ...extra }] });
    expect(side(after(archived({}), { type: "openRoutine", routineId: "r1", botId: "bo" }))).toEqual({ tabs: ["bot", "routine"], front: "routine", shown: true });
    const moved = archived({ movedTo: { team: { id: "studio", name: "Studio" }, state: "moved", at: 1 } });
    expect(after(moved, { type: "openRoutine", routineId: "r1", botId: "bo" })).toBe(moved);
  });

  it("goes back to the tab seen before when the front one closes, and never closes the bot's own", () => {
    const three = after(start, open(design), open(page), open(helper), { type: "frontTab", id: tabId(design) }, { type: "frontTab", id: tabId(helper) });
    expect(side(after(three, close(helper))).front).toBe("design");
    expect(side(after(three, close(helper), close(design), close(page)))).toEqual({ tabs: ["bot"], front: "bot", shown: true });
    expect(side(after(three, close({ kind: "bot" }))).tabs).toContain("bot");
  });

  it("closes and opens whole, with its tabs kept", () => {
    const two = after(start, open(design), open(page));
    const closed = after(two, { type: "closeSide" });
    expect(side(closed)).toMatchObject({ tabs: ["bot", "design", "document"], shown: false });
    expect(side(after(closed, { type: "showSide" }))).toEqual(side(two));
  });

  it("shows a thread once: its tab closes when it becomes the open chat", () => {
    const own: SideTab = { kind: "helper", botId: "ada", threadId: "ada-work", name: "Build" };
    const beside = after(start, open(design), open(own));
    const opened = after(beside, { type: "botPatched", bot: { ...bot("ada"), threadId: "ada-work" } });
    expect(side(opened)).toEqual({ tabs: ["bot", "design"], front: "design", shown: true });
  });

  it("counts the inbox as visited, so closing a tab goes back to it", () => {
    const visited = after(start, open(design), open(inbox), open(page));
    expect(side(after(visited, close(page)))).toMatchObject({ front: "inbox", shown: true });
    expect(side(after(visited, close(page), go("bo")))).toMatchObject({ front: "inbox", shown: true });
    expect(side(after(visited, close(page), close(inbox)))).toMatchObject({ front: "design", shown: true });
  });

  it("has the inbox in front again when the side is closed and opened, and what was under it once it closes", () => {
    const back = after(start, open(design), open(inbox), { type: "closeSide" }, { type: "showSide" });
    expect(side(back)).toMatchObject({ front: "inbox", shown: true });
    expect(side(after(back, close(inbox)))).toMatchObject({ front: "design", shown: true });
  });

  it("has the bot's tab in front when the person closes the inbox over a closed side, and no side when the inbox makes way for a chat", () => {
    const reading = after(start, open(inbox));
    expect(side(after(reading, { type: "closeTab", id: "inbox", keepsSide: true }))).toEqual({ tabs: ["bot"], front: "bot", shown: true });
    expect(side(after(reading, close(inbox))).shown).toBe(false);
  });

  it("shows the chat a link opens: an expanded tab lets go of it, with every tab kept", () => {
    const covered = after(start, go("bo"), open(page), open(design), { type: "expandSide", expanded: true }, go("ada"));
    const linked = after(covered, go("bo"), { type: "revealThread", threadId: "bo-main" });
    expect(sideExpanded(linked.rightSide!, "bo")).toBe(false);
    expect(side(linked)).toMatchObject({ tabs: ["bot", "document", "design"], front: "design", shown: true });
  });

  it("opens the browser of the bot that asks for a sign-in as a tab, and leaves the open chat alone", () => {
    const asked = after(start, { type: "openSignIn", botId: "bo", messageId: "m1", url: "https://example.com/login", site: "example.com", place: "browser" });
    expect(asked.selectedId).toBe("ada");
    expect(frontTab(asked.rightSide!, "ada")).toEqual({ kind: "browser", botId: "bo" });
    expect(asked.signInFocus).toMatchObject({ botId: "bo", url: "https://example.com/login" });
  });

  it("keeps the inbox in front when the person goes to another bot", () => {
    expect(side(after(start, open(inbox), go("bo")))).toMatchObject({ tabs: ["bot", "inbox"], front: "inbox", shown: true });
  });

  it("keeps a device's screen in front when the person goes to another bot, in one tab however often it is opened", () => {
    const elsewhere = after(start, open(screen), go("bo"));
    for (const state of [elsewhere, after(elsewhere, open({ ...screen, name: "Desk" }))]) expect(side(state)).toEqual({ tabs: ["bot", "screen"], front: "screen", shown: true });
  });

  it("keeps the list of tasks in front when the person goes to another bot, and after a restart", () => {
    let kept: string | null = null;
    vi.stubGlobal("localStorage", { getItem: () => kept, setItem: (_: string, value: string) => { kept = value; } });
    const elsewhere = after(start, open(tasks), go("bo"));
    saveRightSide(elsewhere);
    for (const state of [elsewhere, { ...elsewhere, rightSide: savedRightSide() }]) expect(side(state)).toEqual({ tabs: ["bot", "tasks"], front: "tasks", shown: true });
    vi.unstubAllGlobals();
  });

  const worksOn = (surface: "cloud" | "browser" | "local", surfaceAuto?: true) => ({ tasks: [{ threadId: "ada-main", surface, surfaceAuto }] as Bot["tasks"] });

  it("shows the place a bot works in: its own computer, its browser, or the setting that says where", () => {
    const asks = (change: Partial<Bot>, config: object) => after({ ...start, bots: [{ ...bot("ada"), ...change }, bot("bo")], selectedId: "bo", config: config as AppState["config"] }, { type: "toggleComputer", open: true, botId: "ada" });
    const cloud = asks({ ...worksOn("cloud"), vpsAlias: "desk" }, {});
    expect([cloud.selectedId, frontTab(cloud.rightSide!, "ada")]).toEqual(["ada", { kind: "computer", botId: "ada", wake: true }]);
    expect(side(asks({}, { features: { browser: true } })).front).toBe("browser");
    expect(asks({}, { features: { browser: false } })).toMatchObject({ settingsOpen: true, botSettingsSection: "access", selectedId: "ada" });
  });

  it("opens a bot's own computer only where its device can give it one and the conversation works there", () => {
    const front = (change: Partial<Bot>, config: object = {}) => {
      const state = { ...start, bots: [{ ...bot("ada"), ...change }], config: { features: { browser: true }, ...config } as AppState["config"] };
      const asked = after(state, { type: "toggleComputer", open: true, botId: "ada" });
      return frontTab(asked.rightSide!, "ada")!.kind;
    };
    const fromList = { vps: { configured: false, anyBot: true } };
    expect(front(worksOn("cloud"), fromList)).toBe("computer");
    expect(front(worksOn("cloud", true), fromList)).toBe("computer");
    expect(front(worksOn("local"), fromList)).toBe("browser");
    expect(front(worksOn("browser"), fromList)).toBe("browser");
    expect(front(worksOn("cloud"))).toBe("browser");

    noteDeviceFacts("studio", { config: { features: { browser: true }, ...fromList } as AppState["config"] });
    noteDeviceFacts("laptop", { config: { features: { browser: true } } as AppState["config"] });
    expect(front({ ...worksOn("cloud"), device: { id: "studio", name: "Studio" } })).toBe("computer");
    expect(front({ ...worksOn("cloud"), device: { id: "laptop", name: "Laptop" } }, fromList)).toBe("browser");
  });

  it("shows a bot's browser only where the bot may use one: its device has it on, and the bot has it on", () => {
    const asked = (change: Partial<Bot>) => {
      const state = { ...start, bots: [{ ...bot("ada"), ...change }], config: { features: { browser: true } } as AppState["config"] };
      return frontTab(after(state, { type: "toggleComputer", open: true, botId: "ada" }).rightSide!, "ada")!.kind;
    };
    expect(asked({})).toBe("browser");
    expect(asked({ browser: false })).toBe("bot");

    noteDeviceFacts("shed", { config: { features: { browser: false } } as AppState["config"] });
    expect(asked({ device: { id: "shed", name: "Shed" } })).toBe("bot");
  });

  it("covers the chat for one bot only, and only for a tab that can", () => {
    const covers = (state: AppState) => sideExpanded(state.rightSide!, state.selectedId);
    const expanded = after(start, open(page), open(design), { type: "expandSide", expanded: true });
    expect(covers(expanded)).toBe(true);
    expect(covers(after(expanded, { type: "frontTab", id: tabId(page) }))).toBe(false);
    expect(covers(after(expanded, go("bo")))).toBe(false);
    expect(covers(after(expanded, go("bo"), go("ada")))).toBe(true);
  });

  it("keeps the order the person drags the tabs into", () => {
    const moved = after(start, open(design), open(page), open(helper), { type: "orderTabs", ids: [helper, design, page].map(tabId) });
    expect(side(moved).tabs).toEqual(["bot", "helper", "design", "document"]);
  });
});

describe("the right side after a restart", () => {
  const stored = new Map<string, string>();
  beforeEach(() => vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) }));
  afterEach(() => { vi.unstubAllGlobals(); stored.clear(); });

  it("has the same tabs, front one and width", () => {
    const left = after(start, open(design), open(helper), open(inbox), { type: "frontTab", id: tabId(design) }, { type: "resizeSide", width: 640 });
    saveRightSide(left);
    const back = { ...start, rightSide: savedRightSide() };
    expect(side(back)).toEqual({ tabs: ["bot", "design", "helper", "inbox"], front: "design", shown: true });
    expect(savedSideWidth()).toBe(640);
  });

  it("takes over the width dragged in a version that had two: the wide one, else the narrow one, else none", () => {
    const from = (draggedWidths: object) => {
      stored.set("tako.rightSide.v1", JSON.stringify({ chats: {}, appTabs: [], appFront: null, size: "narrow", draggedWidths, openedLast: "side" }));
      return savedSideWidth();
    };
    expect([from({ narrow: 420, wide: 700 }), from({ narrow: 420, wide: null }), from({ narrow: null, wide: null })]).toEqual([700, 420, null]);
  });

  it("still shows the page to pick a new tab", () => {
    const left = after(start, open(design), { type: "frontTab", id: NEW_PAGE });
    saveRightSide(left);
    const back = { ...start, rightSide: savedRightSide() };
    expect(frontId(back.rightSide, "ada")).toBe(NEW_PAGE);
    expect(side(back)).toEqual(side(left));
  });

  it("has the inbox in front again when the side was closed on it", () => {
    saveRightSide(after(start, open(design), open(inbox), { type: "closeSide" }));
    expect(side(after({ ...start, rightSide: savedRightSide() }, { type: "showSide" }))).toMatchObject({ tabs: ["bot", "design", "inbox"], front: "inbox" });
  });

  it("leaves out a saved tab this version can't draw", () => {
    saveRightSide(after(start, open(design)));
    const [[key, saved]] = [...stored] as [[string, string]];
    stored.set(key, saved.replace('"kind":"design"', '"kind":"from a newer version"'));
    expect(side({ ...start, rightSide: savedRightSide() })).toMatchObject({ tabs: ["bot"], front: "bot" });
    stored.set(key, "not json");
    expect(savedRightSide()).toEqual(emptyRightSide);
  });
});
