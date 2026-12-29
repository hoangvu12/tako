// @vitest-environment happy-dom
import { act, createElement, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { ConnectedAccount } from "../../../../../../packages/shared/connected-apps";
import { setLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { emptyRightSide, frontTab } from "@/state/right-side";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, reducer, type Action, type AppState, type Bot } from "@/state/store";
import { LIST_CHANGED_FRAME } from "../../../../../../packages/shared/list-changes";
import type { CheckInLook, CheckInOutcome, CheckInStatus, CheckInView, ProactivePrefs } from "../../../../../../packages/shared/check-in";
import { CheckInTab } from "./CheckInTab";
import { TellMeTab } from "./TellMeTab";
import { CheckInRow } from "./CheckInRow";
import { closeTopLayer } from "@/mobile/back-layers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOUR = 3_600_000;
const now = Date.now();
const LOOKED_AT = now - HOUR;
const bot = (id: string, name: string, extra: object = {}): Bot => ({ id, threadId: `${id}-main`, name, title: "", description: "", color: "blue", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
  notifications: true, unread: false, messages: [], tasks: [], ...extra }) as unknown as Bot;
const tako = bot("tako", "Tako", { defaultBot: {} });
const planner = bot("planner", "Planner");

const OFF: CheckInStatus = { enabled: false, looksPerDay: 3 };
const ON: CheckInStatus = { enabled: true, looksPerDay: 3 };
const look = (id: string, outcome: CheckInOutcome, extra: Partial<CheckInLook> = {}): CheckInLook => ({ id, at: LOOKED_AT, botId: "tako", wokeBy: [], read: [], outcome, costUsd: 0, refused: [], ...extra });
const view = (status: CheckInStatus, looks: CheckInLook[] = []): CheckInView => ({ status, looks, tellMe: { tell: [], never: [], quiet: null }, running: null, weekUsd: looks.reduce((sum, one) => sum + (one.costUsd ?? 0), 0) });

let root: Root;
let state: AppState;
let kept: CheckInView;
let refusal: string | null;
let held: Promise<void> | null;
let writes: Array<[string, unknown]>;
let answer: ProactivePrefs;
let connected: ConnectedAccount[];

function App({ start }: { start: AppState }) {
  const [current, dispatch] = useReducer(reducer, start);
  state = current;
  const tab = frontTab(current.rightSide!, current.selectedId);
  const shown = current.bots.find((one) => one.id === current.selectedId)!;
  const value = { state: current, dispatch: (action: Action) => dispatch(action), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  return createElement(BotEditorStore, { value, children: tab?.kind === "checkIn" ? createElement(CheckInTab) : tab?.kind === "tellMe" ? createElement(TellMeTab) : createElement(CheckInRow, { bot: shown }) });
}

beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  writes = [];
  refusal = null;
  held = null;
  kept = view(OFF);
  connected = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (path, init) => {
    const ask = `${init?.method ?? "GET"} ${String(path)}`;
    if (ask === "GET /api/connectors/accounts") return new Response(JSON.stringify({ accounts: connected }));
    if (ask === "GET /api/check-in") return new Response(JSON.stringify(kept));
    if (ask.endsWith(" /api/check-in/tell-me")) {
      writes.push([ask, JSON.parse(String(init!.body))]);
      await held;
      if (refusal) return new Response(JSON.stringify({ error: refusal }), { status: 409 });
      kept = { ...kept, tellMe: answer };
      return new Response(JSON.stringify(answer));
    }
    if (ask !== "PATCH /api/check-in") return new Response("{}");
    const change = JSON.parse(String(init!.body)) as Partial<CheckInStatus>;
    writes.push([ask, change]);
    if (refusal) return new Response(JSON.stringify({ error: refusal }), { status: 400 });
    const { pausedAt: _, ...status } = { ...kept.status, ...change };
    kept = { ...kept, status };
    return new Response(JSON.stringify(status));
  }));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

const settle = () => act(() => new Promise<void>((resolve) => { setTimeout(resolve, 80); }));
const reads = () => vi.mocked(fetch).mock.calls.filter(([path, init]) => String(path) === "/api/check-in" && !init?.method).length;
const said = (one: Element) => one.getAttribute("aria-label") ?? one.textContent?.trim() ?? "";
const named = (name: string) => {
  const one = [...document.querySelectorAll<HTMLElement>("button")].find((each) => said(each).startsWith(name));
  if (!one) throw new Error(`Nothing here is called "${name}": ${[...document.querySelectorAll("button")].map(said).join(" | ")}`);
  return one;
};
const press = async (name: string) => { await act(async () => named(name).click()); await settle(); };
const text = () => document.body.textContent ?? "";
const alerts = () => [...document.querySelectorAll("[role=alert]")].map((one) => one.textContent);
const isOn = () => document.querySelector("[role=switch]")!.getAttribute("aria-checked") === "true";

async function show(given: Partial<AppState> = {}) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const start: AppState = { ...initialState, hydrated: true, connected: true, bots: [tako, planner], selectedId: "tako", rightSide: emptyRightSide, ...given };
  await act(async () => root.render(createElement(App, { start })));
  await settle();
}
async function openPage(given: Partial<AppState> = {}) {
  await show(given);
  await press("Check-in,");
}

describe("the check-in's row on a bot's first tab", () => {
  it("stands only on the main bot and opens the check-in beside the chat", async () => {
    await show();
    expect(said(named("Check-in,"))).toBe("Check-in, Up to 3 looks a day when on");
    await press("Check-in,");
    expect(frontTab(state.rightSide!, "tako")?.kind).toBe("checkIn");
    expect(text()).toContain("Tako watches things for you in the background and writes first when something matters.");
    act(() => root.unmount());
    await show({ selectedId: "planner" });
    expect(text()).not.toContain("Check-in");
  });

  it("moves to the bot the person made the main one", async () => {
    await show({ selectedId: "planner", config: { ...initialState.config!, mainBotId: "planner" } });
    expect(said(named("Check-in,"))).toContain("Up to 3 looks a day");
  });

  it("switches the check-in on from the row and says a look count without 'when on'", async () => {
    await show();
    await act(async () => document.querySelector<HTMLElement>("[role=switch]")!.click());
    await settle();
    expect(writes).toEqual([["PATCH /api/check-in", { enabled: true }]]);
    expect(said(named("Check-in,"))).toBe("Check-in, Up to 3 looks a day");
  });
});

describe("the check-in's page", () => {
  it("says the price while off, and Turn on switches it on", async () => {
    await openPage();
    expect(text()).toContain("A look is skipped, at no cost, when nothing changed.");
    expect(text()).toContain("No looks yet.");
    expect(isOn()).toBe(false);
    await press("Turn on");
    expect(writes).toEqual([["PATCH /api/check-in", { enabled: true }]]);
    expect(isOn()).toBe(true);
    expect(text()).not.toContain("A look is skipped, at no cost, when nothing changed.");
    expect(alerts()).toEqual([]);
  });

  it("saves how often it looks", async () => {
    kept = view(ON);
    await openPage();
    await press("Once a day");
    expect(writes).toEqual([["PATCH /api/check-in", { looksPerDay: 1 }]]);
    expect(named("Once a day").getAttribute("aria-checked")).toBe("true");
  });

  it("says why and stays off when the change is refused", async () => {
    await openPage();
    refusal = "The check-in can't start without a main bot";
    await press("Turn on");
    expect(alerts()).toEqual([`Couldn't save: ${refusal}`]);
    expect(isOn()).toBe(false);
    expect(text()).toContain("A look is skipped, at no cost, when nothing changed.");
  });

  it("says it paused itself, and Turn on starts it again", async () => {
    kept = view({ enabled: false, looksPerDay: 3, pausedAt: now - HOUR }, [look("p", { kind: "paused" })]);
    await openPage();
    expect(document.querySelector("[role=status]")!.textContent).toContain("Paused itself after 2 weeks without an answer");
    expect(text()).not.toContain("A look is skipped, at no cost, when nothing changed.");
    await press("Turn on");
    expect(isOn()).toBe(true);
    expect(document.querySelector("[role=status]")).toBeNull();
  });

  const opened = () => [...document.querySelectorAll("dt")].map((name) => [name.textContent, [...name.nextElementSibling!.children].map((line) => line.textContent)]);
  const titles = () => [...document.querySelectorAll("li [data-row-title]")].map((one) => one.textContent);
  const values = () => [...document.querySelectorAll("li [data-panel-value]")].map((one) => one.textContent);

  const pressLook = async (title: string) => {
    const row = [...document.querySelectorAll("li")].find((one) => one.querySelector("[data-row-title]")?.textContent === title);
    await act(async () => row!.querySelector("button")!.click());
    await settle();
  };

  it("lists three looks with the week's cost, then all of them, each with what came out", async () => {
    kept = view(ON, [
      look("a", { kind: "told", about: "your flight to SF is delayed" }, { costUsd: 0.06 }),
      look("b", { kind: "skipped", why: "nothing-new" }),
      look("c", { kind: "quiet" }, { costUsd: 0.03 }),
      look("d", { kind: "did" }, { costUsd: 0.04, did: [{ kind: "listed", name: "Pay the invoice" }, { kind: "acted", app: "Gmail", action: "Send Email", to: "dana@example.com" }] }),
      look("e", { kind: "failed", error: "Gmail didn't answer" }, { costUsd: null }),
      look("f", { kind: "waits", about: "the deck is due" }),
    ]);
    await openPage();
    expect(titles()).toHaveLength(3);
    expect(text()).toContain("$0.13 in 7 days");
    await press("Show all 6");
    expect(titles()).toEqual(["Told you: your flight to SF is delayed", "Nothing changed, skipped", "Looked, nothing worth telling you", "Sent an email with Gmail to dana@example.com, and 1 more", "Failed: Gmail didn't answer", "Tells you soon: the deck is due"]);
    expect(values()).toEqual(["$0.06", "$0.00", "$0.03", "$0.04", "-", "$0.00"]);
  });

  it("names the first look, the catch-up on an app, the look into one thing and the review by the day it looked back at, and says when a look runs", async () => {
    const at = (daysAgo: number) => { const day = new Date(); day.setDate(day.getDate() - daysAgo); day.setHours(3, 0, 0, 0); return day.getTime(); };
    kept = { ...view(ON, [
      look("a", { kind: "quiet" }, { kind: "review", at: at(0) }), look("b", { kind: "did" }, { kind: "review", at: at(2), did: [{ kind: "remembered", text: "Dana leads the project" }] }),
      look("c", { kind: "quiet" }, { kind: "new-app", about: "Gmail, Slack", at: at(2) }), look("d", { kind: "quiet" }, { kind: "first", at: at(3) }), look("e", { kind: "quiet" }, { kind: "follow-up", about: "Shed permit", at: at(3) }),
    ]), running: { at: now } };
    await openPage();
    await press("Show all 5");
    expect(titles()).toEqual(["Reviewed yesterday", `Reviewed ${new Date(at(3)).toLocaleDateString("en", { weekday: "long" })}`, "Caught up on Gmail, Slack", "First look, the last 4 weeks", "Looked into Shed permit"]);
    expect(text()).toContain("Looking now");
  });

  it("makes one line of skipped looks that follow each other, with their times in it", async () => {
    const skipped = (id: string, hoursAgo: number) => look(id, { kind: "skipped", why: "nothing-new" }, { at: LOOKED_AT - hoursAgo * HOUR });
    kept = view(ON, [skipped("a", 0), skipped("b", 1), skipped("c", 2), look("d", { kind: "quiet" }), skipped("e", 4)]);
    await openPage();
    expect(titles()).toEqual(["Nothing changed, 3 looks skipped", "Looked, nothing worth telling you", "Nothing changed, skipped"]);
    await pressLook("Nothing changed, 3 looks skipped");
    const [[name, [times]]] = opened() as [[string, [string]]];
    expect(name).toBe("Skipped");
    expect(times.match(/\d+:\d\d/g)).toHaveLength(3);
  });

  it("opens a look on what it asked itself, read, found and did", async () => {
    kept = view(ON, [
      look("a", { kind: "told", about: "the deck is due" }, {
        asked: ["What changed since 8 AM?", "Can I save you time?"],
        read: [{ kind: "app", app: "gmail", name: "Gmail" }, { kind: "promises" }, { kind: "chat", botId: "planner", name: "Planner" }, { kind: "app", app: "web", name: "shop.example" }],
        found: ["Dana still waits for the deck."],
        did: [
          { kind: "listed", name: "Send Dana the deck" }, { kind: "updated", name: "Book the room" }, { kind: "finished", name: "Pay the invoice" }, { kind: "dropped", name: "Old errand" },
          { kind: "remembered", text: "Dana leads the project" }, { kind: "listed", name: "Write to Dana" }, { kind: "prepared", title: "Write to Dana" }, { kind: "prepared", title: "Plan the week" },
          { kind: "acted", app: "Calendar", action: "Create Event" }, { kind: "acted", app: "Gmail", action: "Send Email", to: "dana@example.com", isUnsure: true },
        ],
      }),
      look("b", { kind: "skipped", why: "nothing-new" }),
      look("c", { kind: "quiet" }, { refused: [{ app: "Gmail", action: "Send Email", why: "It says yes to 90 euros, and you allowed 80." }, { app: "Google Calendar", action: "Create Event", why: "You only allowed the dentist." }, { app: "shop.example", action: "Place order", why: "The total is above 30 euros." }, { app: "Slack", action: "Post Message" }] }),
    ]);
    await openPage();
    await pressLook("Told you: the deck is due");
    expect(opened()).toEqual([
      ["Asked", ["What changed since 8 AM?", "Can I save you time?"]],
      ["Read", ["Gmail, What I'm keeping track of, your chat with Planner, shop.example"]],
      ["Found", ["Dana still waits for the deck."]],
      ["Did", ["Added to the list: Send Dana the deck", "Updated on the list: Book the room", "Finished: Pay the invoice", "Taken off the list: Old errand", "Remembered: Dana leads the project", "Prepared and added to the list: Write to Dana", "Prepared: Plan the week", "Calendar: Create Event", "May have sent an email with Gmail to dana@example.com"]],
    ]);
    await pressLook("Told you: the deck is due");
    await pressLook("Nothing changed, skipped");
    expect(opened()).toEqual([["Read", ["Nothing, no AI turn ran"]]]);
    await pressLook("Nothing changed, skipped");
    await pressLook("Looked, nothing worth telling you");
    expect(opened()).toEqual([["Read", ["No apps, chats or memory"]], ["Refused", ["Didn't send an email with Gmail. It says yes to 90 euros, and you allowed 80.", "Google Calendar: Create Event. You only allowed the dentist.", "shop.example: Place order. The total is above 30 euros."]]]);
  });

  it("names the connected apps it reads, or says there are none yet", async () => {
    await openPage();
    expect(text()).toContain("Connected appsNone yet");
    expect(document.querySelector("[role=img][aria-label='Tako, Planner']")).not.toBeNull();
    connected = [{ id: "1", app: "slack", label: "Work", way: "key", connectedAt: 1 }, { id: "2", app: "gmail", label: "Me", way: "key", connectedAt: 1 }];
    publishLiveFrame({ kind: LIST_CHANGED_FRAME, list: "connected-apps" });
    await settle();
    expect(text()).not.toContain("None yet");
    expect(document.querySelector("[role=img][aria-label='gmail, slack']")).not.toBeNull();
  });

  it.each<[ProactivePrefs, string]>([
    [{ tell: [], never: [], quiet: null }, "Nothing set"],
    [{ tell: ["Flight changes"], never: ["Crypto", "Sports"], quiet: null }, "3 saved"],
    [{ tell: [], never: [], quiet: { from: "21:30", to: "08:00" } }, "Quiet 9:30 PM to 8 AM"],
    [{ tell: ["Flight changes"], never: [], quiet: { from: "21:30", to: "08:00" } }, "1 saved, quiet 9:30 PM to 8 AM"],
  ])("says on the row what is set: %j", async (tellMe, says) => {
    kept = { ...view(ON), tellMe };
    await openPage();
    expect(said(named("What to tell me about"))).toBe(`What to tell me about${says}`);
  });
});

describe("What to tell me about", () => {
  const field = (name: string) => {
    const one = [...document.querySelectorAll("input")].find((each) => (each.getAttribute("aria-label") ?? document.getElementById(each.getAttribute("aria-labelledby")!)?.textContent) === name);
    if (!one) throw new Error(`No field is called "${name}"`);
    return one;
  };
  const type = async (name: string, value: string) => {
    const one = field(name);
    await act(async () => {
      one.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(one, value);
      one.dispatchEvent(new Event("input", { bubbles: true }));
    });
    return one;
  };
  const part = (name: string) => [...document.querySelectorAll("section")].find((one) => (one.getAttribute("aria-label") ?? one.querySelector("h3")?.textContent) === name)!.textContent!;
  const fields = () => [...document.querySelectorAll("input:not([aria-hidden=true])")].map((one) => one.getAttribute("aria-label") ?? document.getElementById(one.getAttribute("aria-labelledby")!)?.textContent);
  const quietHoursOn = () => document.querySelector("[role=switch][aria-label='Quiet hours']")!.getAttribute("aria-checked") === "true";
  const openTellMe = async (tellMe: ProactivePrefs) => {
    answer = tellMe;
    kept = { ...view(ON), tellMe };
    await openPage();
    await press("What to tell me about");
  };
  const NOTHING: ProactivePrefs = { tell: [], never: [], quiet: null };
  const checkInChanged = async () => { await act(async () => publishLiveFrame({ kind: LIST_CHANGED_FRAME, list: "check-in" })); await settle(); };

  it("opens beside the chat from the check-in, saying what is empty and that no quiet hours are set", async () => {
    await openTellMe(NOTHING);
    expect(frontTab(state.rightSide!, "tako")?.kind).toBe("tellMe");
    expect(state.appSettingsOpen).toBe(false);
    expect(part("Tell me about")).toContain("Nothing here yet.");
    expect(part("Never tell me about")).toContain("Nothing here yet.");
    expect(part("Quiet hours")).toContain("None set");
    expect(quietHoursOn()).toBe(false);
    expect(fields()).toEqual(["Tell me about", "Never tell me about"]);
  });

  it("shows a wait on Add only while the typed line is being added, not while another one goes", async () => {
    await openTellMe({ ...NOTHING, tell: ["Flight changes"] });
    const waits = () => field("Tell me about").form!.querySelector("[type=submit]")!.getAttribute("aria-busy") === "true";
    const hold = () => { let release = () => {}; held = new Promise((done) => { release = done; }); return release; };
    const typed = await type("Tell me about", "Emails from Dana");
    answer = NOTHING;
    let release = hold();
    await press("Remove Flight changes");
    expect(writes).toEqual([["DELETE /api/check-in/tell-me", { rule: "tell", text: "Flight changes" }]]);
    expect(waits()).toBe(false);
    release();
    await settle();
    release = hold();
    await act(async () => typed.form!.requestSubmit());
    expect(waits()).toBe(true);
    release();
    await settle();
    expect(waits()).toBe(false);
  });

  it("adds a typed line and empties the field, or keeps the words and says why when it can't be saved", async () => {
    await openTellMe(NOTHING);
    refusal = "The main bot's memory is off, so this can't be saved.";
    const typed = await type("Never tell me about", " Crypto prices ");
    const send = async () => { await act(async () => typed.form!.requestSubmit()); await settle(); };
    await send();
    expect(alerts()).toEqual([`Couldn't save: ${refusal}`]);
    expect(typed.value).toBe(" Crypto prices ");
    refusal = null;
    answer = { ...NOTHING, never: ["Crypto prices"] };
    await send();
    expect(writes.at(-1)).toEqual(["POST /api/check-in/tell-me", { rule: "never", text: "Crypto prices" }]);
    expect(part("Never tell me about")).toContain("Crypto prices");
    expect(typed.value).toBe("");
    expect(alerts()).toEqual([]);
  });

  it("removes the line whose button is pressed", async () => {
    await openTellMe({ ...NOTHING, tell: ["Flight changes", "Emails from Dana"] });
    answer = { ...NOTHING, tell: ["Emails from Dana"] };
    await press("Remove Flight changes");
    expect(writes).toEqual([["DELETE /api/check-in/tell-me", { rule: "tell", text: "Flight changes" }]]);
    expect(part("Tell me about")).not.toContain("Flight changes");
    expect(part("Tell me about")).toContain("Emails from Dana");
  });

  it("turns quiet hours on from 11 PM to 7 AM, saves a changed time, keeps the saved one when the typed time is none, and turns them off", async () => {
    await openTellMe(NOTHING);
    const leave = async (one: HTMLElement) => { await act(async () => one.blur()); await settle(); };
    answer = { ...NOTHING, quiet: { from: "23:00", to: "07:00" } };
    await press("Quiet hours");
    expect(writes).toEqual([["POST /api/check-in/tell-me", { rule: "quiet", text: "23:00 to 07:00" }]]);
    expect(quietHoursOn()).toBe(true);
    expect([field("From").value, field("To").value]).toEqual(["11:00 PM", "7:00 AM"]);
    expect(part("Quiet hours")).toContain("Messages wait until they end");
    answer = { ...NOTHING, quiet: { from: "21:30", to: "07:00" } };
    await leave(await type("From", "9:30pm"));
    expect(writes.at(-1)).toEqual(["POST /api/check-in/tell-me", { rule: "quiet", text: "21:30 to 07:00" }]);
    expect([field("From").value, field("To").value]).toEqual(["9:30 PM", "7:00 AM"]);
    await leave(await type("To", "soon"));
    expect(writes).toHaveLength(2);
    expect(field("To").getAttribute("aria-invalid")).toBe("true");
    answer = NOTHING;
    await press("Quiet hours");
    expect(writes.at(-1)).toEqual(["DELETE /api/check-in/tell-me", { rule: "quiet" }]);
    expect(quietHoursOn()).toBe(false);
    expect(fields()).toEqual(["Tell me about", "Never tell me about"]);
    expect(part("Quiet hours")).toContain("None set");
  });

  it("shows the quiet hours the server holds once it says the check-in changed", async () => {
    await openTellMe(NOTHING);
    kept = { ...kept, tellMe: { ...NOTHING, quiet: { from: "22:00", to: "06:30" } } };
    await checkInChanged();
    expect(quietHoursOn()).toBe(true);
    expect([field("From").value, field("To").value]).toEqual(["10:00 PM", "6:30 AM"]);
    kept = { ...kept, tellMe: NOTHING };
    await checkInChanged();
    expect(quietHoursOn()).toBe(false);
    expect(fields()).toEqual(["Tell me about", "Never tell me about"]);
  });
});

describe("opening the check-in again", () => {
  const checkInChanged = async () => { await act(async () => publishLiveFrame({ kind: LIST_CHANGED_FRAME, list: "check-in" })); };
  const told = (id: string, about: string) => look(id, { kind: "told", about });

  it("shows what it showed at once and asks nothing", async () => {
    kept = view(ON, [told("a", "the deck is due")]);
    await openPage();
    const before = reads();
    act(() => root.unmount());
    await openPage();
    expect(text()).toContain("Told you: the deck is due");
    expect(reads()).toBe(before);
  });

  it("asks once more after a change while it was closed", async () => {
    kept = view(ON, [told("a", "the deck is due")]);
    await openPage();
    const before = reads();
    act(() => root.unmount());
    kept = view(ON, [told("b", "your flight is delayed")]);
    await checkInChanged();
    await openPage();
    expect(text()).toContain("Told you: your flight is delayed");
    expect(reads()).toBe(before + 1);
  });

  it("keeps the looks when a refresh fails, says so, and Try again clears that", async () => {
    kept = view(ON, [told("a", "the deck is due")]);
    await openPage();
    const answers = globalThis.fetch;
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
    await checkInChanged();
    await settle();
    expect(text()).toContain("Told you: the deck is due");
    vi.stubGlobal("fetch", answers);
    await press("Couldn't refresh. Try again");
    expect(text()).not.toContain("Couldn't refresh");
  });
});

describe("the check-in in the phone app", () => {
  beforeEach(() => { document.documentElement.dataset.mobileApp = "ios"; });
  afterEach(() => { delete document.documentElement.dataset.mobileApp; });

  const page = (title: string) => document.querySelector(`[role=dialog][aria-label="${title}"]:not([inert])`);
  const back = async () => { await act(async () => { closeTopLayer(); }); await settle(); };

  it("opens from its row, opens What to tell me about and the permissions on top, and Android's back leaves one page at a time", async () => {
    await openPage();
    expect(page("Check-in")?.textContent).toContain("No looks yet.");
    await press("What to tell me about");
    expect(page("What to tell me about")).not.toBeNull();
    await back();
    expect(page("What to tell me about")).toBeNull();
    await press("Sends, books or changes things");
    expect(page("Permissions")?.textContent).toContain("Never ask");
    await back();
    expect(page("Permissions")).toBeNull();
    expect(page("Check-in")).not.toBeNull();
    await back();
    expect(page("Check-in")).toBeNull();
  });
});

describe("what a check-in may send, book or change", () => {
  const may = () => named("Sends, books or changes things").textContent;

  it("says only what the person allowed, or that it always asks on Supervised, and opens the permissions", async () => {
    kept = view(ON);
    await openPage();
    expect(may()).toContain("Only what you allowed");
    await press("Sends, books or changes things");
    expect(state.appSettingsSection).toBe("permissions");
    act(() => root.unmount());
    await openPage({ config: { ...initialState.config!, permissions: { mode: "supervised", checkingModel: null, rules: { askFirst: [], neverAsk: [] } } } });
    expect(may()).toContain("Always asks you first");
    expect(may()).not.toContain("Only what you allowed");
  });
});
