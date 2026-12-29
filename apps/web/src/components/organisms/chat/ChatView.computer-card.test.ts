// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { forgetStops, sendStop } from "@/lib/stop-turn";
import { reduceRightSide } from "@/state/right-side";
import { BotEditorStore, initialState, type Action, type AppState, type Bot, type InstanceInfo, type Message, type Task } from "@/state/store";
import type { ComputerInUse } from "../../../../../../packages/shared/computer-use";
import { ChatView } from "./ChatView";
import type { SideTab } from "@/components/organisms/right-side/tab-kinds";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const START = 1_800_000_000_000;
const PICTURE = "data:image/jpeg;base64,AAAA";
const instances = [{ instanceId: "test", driverKind: "codex", displayName: "Test", snapshot: { state: "available" } } as InstanceInfo];

let root: Root, container: HTMLDivElement, sent: Action[], pictures: number, browserIsBusy: boolean, using: ComputerInUse | null, devices: object[];
let look: (seen: boolean) => void;
beforeEach(() => {
  vi.useFakeTimers({ now: START + 100 });
  setLocale("en");
  forgetStops();
  sent = []; pictures = 0; browserIsBusy = false; using = null; devices = [];
  forgetAnswers();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly tell: (entries: { isIntersecting: boolean }[]) => void) {}
    observe(element: Element) {
      if (!element.hasAttribute("data-computer-card")) return;
      look = (seen) => this.tell([{ isIntersecting: seen }]);
      look(true);
    }
    unobserve() {}
    disconnect() {}
  });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const path = String(input);
    if (path.includes("/computer-use/picture")) { pictures += 1; return Response.json({ picture: browserIsBusy ? null : PICTURE }); }
    if (path.includes("/computer-use?")) return Response.json({ using });
    if (path === "/api/devices") return Response.json({ tailnet: true, devices });
    return Response.json({});
  });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ask: Message = { id: "u1", role: "user", kind: "text", text: "Fill in the sheet", at: START };
const step = (id: string, at: number, tool: Partial<NonNullable<Message["tool"]>>): Message =>
  ({ id, role: "bot", kind: "activity", at: START + at, tool: { name: "mcp__browser__agent_browser_open", itemId: id, input: '{"url":"https://example.com"}', ...tool } });
const question = (answer?: "chat"): Message => ({
  id: "q1", role: "bot", kind: "options", at: START + 20,
  card: {
    title: "Scout wants to use Workshop", subtitle: "It sees the screen.", options: ["Allow for this chat", "Deny"], requestId: "r1", requestType: "permission", tool: "use_your_computer",
    computer: { deviceId: "d1", name: "Workshop", ...(answer ? { answer } : {}) }, ...(answer ? { answered: "allow" } : {}),
  },
});

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function draw(messages: Message[], how: Partial<Bot> = {}, chat: Partial<Task> = {}, besideIt: SideTab[] = []) {
  const bot = {
    id: "scout", threadId: "t", name: "Scout", title: "", description: "", color: "green", notifications: true, unread: false,
    busy: true, activity: "working", turnStartedAt: START, messages: [ask, ...messages], modelSelection: { instanceId: "test", model: "m" }, ...how,
  } as Bot;
  bot.tasks = [{ threadId: "t", title: "Sheet", createdAt: 1, busy: bot.busy, activity: bot.activity, turnStartedAt: bot.turnStartedAt ?? undefined, modelSelection: bot.modelSelection, ...chat }];
  const rightSide = besideIt.reduce((side, tab) => reduceRightSide(side, { type: "openTab", tab }, bot.id), initialState.rightSide!);
  const state: AppState = { ...initialState, connected: true, selectedId: bot.id, bots: [bot], instances, rightSide };
  const dispatch = (action: Action) => { sent.push(action); };
  const value = { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(ChatView, { bot }) })));
  await pass(50);
}

const card = () => [...container.querySelectorAll<HTMLElement>("[data-computer-card]")].find((one) => !one.closest('[aria-hidden="true"]')) ?? null;
const pill = () => container.querySelector<HTMLElement>("[data-computer-pill]");
const stepLine = () => container.querySelector("[data-computer-step]")?.textContent;
const composer = () => container.querySelector('[data-tour="composer"]')!;

it("asks in the chat, works in the same place once allowed, and leaves the line about the answer", async () => {
  const asking = step("s1", 10, { name: "mcp__computer__desktop_act" });
  await draw([asking, question()]);
  await pass(6_000);
  expect(card()).toBeNull();
  const allow = container.querySelector<HTMLElement>("[data-approval-allow]")!;
  expect(allow.closest("[data-mid]")?.getAttribute("data-mid")).toBe("q1");
  expect(container.querySelectorAll("[data-approval-allow]")).toHaveLength(1);
  expect(allow.compareDocumentPosition(composer()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(composer().querySelector("textarea")?.placeholder).toBe("Answer the approval above");

  await draw([asking, question("chat")]);
  expect(card()?.closest("[data-mid]")?.getAttribute("data-mid")).toBe("q1");
  expect(card()?.textContent).toContain("Using Workshop");
  expect(container.querySelector("[data-approval-allow]")).toBeNull();

  await draw([{ ...asking, tool: { ...asking.tool!, ok: true, ms: 100 } }, question("chat")], { busy: false, activity: "idle" });
  expect(card()).toBeNull();
  expect(container.textContent).toContain("Allowed for this chat · Scout uses this computer");
});

it("shows a bot's own browser only once the work has taken five seconds", async () => {
  await draw([step("s1", 100, { ok: true, ms: 900 })]);
  await pass(8_000);
  expect(card()).toBeNull();
  await draw([step("s1", 100, { ok: true, ms: 900 }), step("s2", 8_200, {})]);
  expect(card()?.textContent).toContain("Using its browser");
  await draw([step("s1", 100, { ok: true, ms: 900 }), step("s2", 8_200, { ok: true, ms: 300 })], { busy: false, activity: "idle" });
  expect(card()).toBeNull();
});

it.each([
  ["web pages", "tab", {}],
  ["apps", "screen", { name: "mcp__computer__desktop_act" }],
] as const)("names the rented computer the bot uses for %s", async (_what, watch, tool) => {
  using = { deviceId: null, name: "Cloudy", watch };
  await draw([step("s1", 100, tool)]);
  await pass(6_000);
  expect([card()?.textContent, pill()?.textContent]).toEqual([expect.stringContaining("Using Cloudy"), expect.stringContaining("Using Cloudy")]);
});

it("names the rented computer the bot went on to from a computer the person allowed", async () => {
  using = { deviceId: null, name: "Cloudy", watch: "tab" };
  await draw([step("s1", 10, { ok: true, ms: 100 }), question("chat"), step("s2", 200, {})]);
  await pass(6_000);
  expect(card()?.textContent).toContain("Using Cloudy");
  await draw([step("s1", 10, { ok: true, ms: 100 }), question("chat"), step("s2", 200, { ok: true, ms: 6_000 })]);
  expect(card()?.textContent).toContain("Using Cloudy");
});

it("stays when the step it came for fails", async () => {
  await draw([step("s1", 100, {})]);
  await pass(6_000);
  const shown = card();
  expect(shown).not.toBeNull();
  await draw([step("s1", 100, { ok: false, ms: 6_500 })]);
  expect(card()).toBe(shown);
});

it("takes a picture after a step, five seconds apart at most, and none while the bot waits or the card is out of sight", async () => {
  const done = (id: string, at: number) => step(id, at, { ok: true, ms: 6_000 });
  await pass(7_000);
  await draw([done("s1", 100)]);
  expect(pictures).toBe(1);
  expect(card()?.querySelector("img")?.getAttribute("src")).toBe(PICTURE);
  const shown = card();
  await pass(20_000);
  expect(pictures).toBe(1);
  await draw([done("s1", 100), done("s2", 7_000)]);
  expect(pictures).toBe(2);
  expect(card()).toBe(shown);
  await draw([done("s1", 100), done("s2", 7_000), done("s3", 8_000)]);
  expect(pictures).toBe(2);
  await pass(5_000);
  expect(pictures).toBe(3);

  await draw([done("s1", 100), done("s2", 7_000), done("s3", 8_000), done("s4", 9_000)], { activity: "waiting-on-you" });
  await pass(10_000);
  expect(stepLine()).toBe("Waiting for you");
  expect(pictures).toBe(3);
  act(() => look(false));
  await draw([done("s1", 100), done("s2", 7_000), done("s3", 8_000), done("s4", 9_000)]);
  await pass(10_000);
  expect(pictures).toBe(3);
});

it("has a picture too when the person watches the computer on the right side from the start", async () => {
  await pass(7_000);
  await draw([step("s1", 100, { ok: true, ms: 6_000 })], {}, {}, [{ kind: "computer", botId: "scout" }]);
  expect(card()?.querySelector("img")?.getAttribute("src")).toBe(PICTURE);
});

it("asks for a picture that doesn't come less often after a few times, and starts over with the next step", async () => {
  browserIsBusy = true;
  const first = step("s1", 100, { ok: true, ms: 6_000 });
  await pass(7_000);
  await draw([first]);
  await pass(3_000);
  const quick = pictures;
  expect(quick).toBeGreaterThanOrEqual(3);
  await pass(60_000);
  expect(pictures - quick).toBeLessThanOrEqual(13);
  const before = pictures;
  await draw([first, step("s2", 70_000, { ok: true, ms: 100 })]);
  await pass(3_000);
  expect(pictures - before).toBeGreaterThanOrEqual(3);
});

it("has its picture within a second or so of the step that kept the browser busy", async () => {
  browserIsBusy = true;
  await draw([step("s1", 100, {})]);
  await pass(6_000);
  await pass(50);
  expect([pictures, card()!.querySelector("img")]).toEqual([1, null]);
  browserIsBusy = false;
  await pass(1_100);
  expect(card()?.querySelector("img")?.getAttribute("src")).toBe(PICTURE);
});

it("has the picture of the page on the right side while the bot's step keeps the browser busy", async () => {
  browserIsBusy = true;
  const page = document.body.appendChild(document.createElement("div"));
  page.dataset.localBrowserSurface = "painted";
  page.append(Object.assign(document.createElement("canvas"), { toDataURL: () => "data:image/jpeg;base64,PAGE" }));
  await draw([step("s1", 100, {})], {}, {}, [{ kind: "browser", botId: "scout" }]);
  await pass(6_000);
  await pass(50);
  expect(card()?.querySelector("img")?.getAttribute("src")).toBe("data:image/jpeg;base64,PAGE");
  page.remove();
});

it("says it above the message box for as long as the card stands, in view or not, with the same Stop", async () => {
  await draw([step("s1", 100, {})]);
  expect([card(), pill()]).toEqual([null, null]);
  await pass(6_000);
  expect(card()).not.toBeNull();
  expect(pill()?.textContent).toContain("Using its browser");
  act(() => look(false));
  expect(pill()?.textContent).toContain("Using its browser");
  act(() => [...pill()!.querySelectorAll("button")].at(-1)!.click());
  act(() => container.querySelector<HTMLElement>("[data-computer-stop]")!.click());
  const stops = sent.filter((action) => action.type === "interrupt");
  expect(stops).toEqual([expect.objectContaining({ botId: "scout", threadId: "t" }), expect.objectContaining({ botId: "scout", threadId: "t" })]);
});

const COMPUTER = { kind: "computer", botId: "scout" } as const;
const OPENS = { type: "openTab", tab: COMPUTER }, CLOSES = { type: "closeSide" };
it.each([
  ["apps on another computer", false, "screen", [], OPENS, "Open Workshop's screen"],
  ["apps on another computer, open already", false, "screen", [COMPUTER], CLOSES, "Open Workshop's screen"],
  ["web pages on the PC the person sits at", true, "tab", [], OPENS, "Open Scout's browser"],
  ["web pages on the PC the person sits at, open already", true, "tab", [COMPUTER], CLOSES, "Open Scout's browser"],
  ["apps on the PC the person sits at, whose screen is in front of them", true, "screen", [], { type: "focusMessage", threadId: "t", messageId: "q1" }, undefined],
] as const)("a click on the line's name and what the picture opens: %s", async (_what, self, watch, open, action, pictureOpens) => {
  window.takoDesktop = {} as typeof window.takoDesktop;
  devices = [{ id: "d1", name: "Workshop", self, platform: "win32" }];
  try {
    using = { deviceId: "d1", name: "Workshop", watch };
    await draw([step("s1", 10, watch === "tab" ? {} : { name: "mcp__computer__desktop_act" }), question("chat")], {}, {}, [...open]);
    const name = pill()!.querySelector("button")!, picture = card()!.querySelector("button[data-computer-picture]");
    expect([name.textContent, name.getAttribute("aria-expanded")]).toEqual([self ? "Using this PC" : "Using Workshop", pictureOpens ? String(open.length > 0) : null]);
    act(() => name.click());
    expect(sent.filter(({ type }) => type === action.type)).toEqual([action]);
    expect(picture?.getAttribute("aria-label")).toBe(pictureOpens);
    sent = [];
    act(() => (picture as HTMLElement | null)?.click());
    expect(sent.filter(({ type }) => type === "openTab")).toEqual(pictureOpens ? [OPENS] : []);
  } finally {
    delete window.takoDesktop;
  }
});

it("keeps the row above the message box inside a 300 px chat with the longest computer name, and gives the name back with the room", async () => {
  const name = "The workshop computer behind the second door upstairs", JUMP = 40, STARTED = 128, MARGINS = 16;
  let chat = 300;
  const resized = new Set<() => void>();
  vi.stubGlobal("ResizeObserver", class {
    constructor(private readonly tell: () => void) { resized.add(tell); }
    observe() {}
    unobserve() {}
    disconnect() { resized.delete(this.tell); }
  });
  const inFlow = (element: Element) => [...element.children].filter((child): child is HTMLElement => child instanceof HTMLElement && child.style.position !== "absolute");
  const widthOf = (element: HTMLElement): number => {
    if (element.matches("[data-started-pill]")) return STARTED;
    if (element.matches("[data-pill-words]")) return Math.min(180, element.textContent!.length * 7) + 6;
    const inside = inFlow(element).reduce((sum, child) => sum + widthOf(child), 0);
    return element.matches("[data-computer-pill] button") ? inside + 30 : element.matches("[data-pill-row]") ? inside + 8 : inside;
  };
  const offsetWidth = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) { return widthOf(this) - (this.matches("[data-pill-words]") ? 6 : 0); });
  const clientWidth = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => chat - MARGINS);
  const words = () => [...pill()!.querySelectorAll<HTMLElement>("[data-pill-words]")].filter((one) => one.style.visibility !== "hidden").map((one) => one.textContent);
  const row = () => JUMP + widthOf(pill()!.closest<HTMLElement>("[data-pill-row]")!);
  try {
    using = { deviceId: "d1", name, watch: "screen" };
    const running = { commands: [{ id: "c1", label: "export", command: "npm run export", startedAt: START, state: "running", canStop: true }] } satisfies Partial<Task>;
    await draw([step("s1", 10, { name: "mcp__computer__desktop_act" }), question("chat")], {}, running);
    act(() => { for (const tell of resized) tell(); });
    expect(container.querySelector("[data-started-pill]")).not.toBeNull();
    expect(row()).toBeLessThanOrEqual(chat);
    expect(words()).toEqual(["Stop"]);
    const open = pill()!.querySelector("button")!;
    expect([open.getAttribute("aria-label"), open.title]).toEqual([`Using ${name}`, `Using ${name}`]);

    chat = 900;
    act(() => { for (const tell of resized) tell(); });
    expect(words()).toEqual([`Using ${name}`, "Stop"]);
    expect(row()).toBeLessThanOrEqual(chat);
  } finally {
    offsetWidth.mockRestore();
    clientWidth.mockRestore();
  }
});

it("says while it stops, and when it could not, until the next step", async () => {
  const work = [step("s1", 100, {})];
  await draw(work);
  await pass(6_000);
  act(() => container.querySelector<HTMLElement>("[data-computer-stop]")!.click());
  let refuse = (_error: Error) => {};
  const stop = sent.find((action) => action.type === "interrupt")!;
  act(() => sendStop(() => new Promise((_done, fail) => { refuse = fail; }), stop, () => {}));
  expect(stepLine()).toBe("Stopping…");
  await act(async () => { refuse(new Error("offline")); });
  expect(stepLine()).toBe("Couldn't stop");
  await draw([step("s1", 100, { ok: true, ms: 7_000 }), step("s2", 7_200, {})]);
  expect(stepLine()).not.toBe("Couldn't stop");
});

it("keeps standing, with the rented computer's name, while the login form waits, through the turn that ends there and the one that goes on", async () => {
  using = { deviceId: null, name: "Cloudy", watch: "tab" };
  const opened = step("s1", 100, { ok: true, ms: 6_000 });
  const form = (state: object): Message => ({ id: "f1", role: "bot", kind: "secret", at: START + 6_200, secret: { target: "customSecret", label: "books.example.test", description: "", placeholder: "", helpUrl: "", requestKey: "k", ...state } });
  await pass(7_000);
  await draw([opened], { turnStartedAt: START + 50 });
  expect(stepLine()).not.toBe("Waiting for you");
  await draw([opened, form({})], { busy: false, activity: "idle", turnStartedAt: undefined });
  await pass(60_000);
  expect([card()?.textContent, stepLine()]).toEqual([expect.stringContaining("Using Cloudy"), "Waiting for you"]);
  const shown = card();
  await draw([opened, form({ provided: true, resumed: true })], { busy: false, activity: "idle", turnStartedAt: undefined });
  await draw([opened, form({ provided: true, resumed: true })], { turnStartedAt: START + 67_300 });
  await pass(5_000);
  expect(card()).toBe(shown);
  expect(stepLine()).not.toBe("Waiting for you");
  await draw([opened, form({ provided: true, resumed: true })], { busy: false, activity: "idle", turnStartedAt: undefined });
  expect(card()).toBeNull();
});
