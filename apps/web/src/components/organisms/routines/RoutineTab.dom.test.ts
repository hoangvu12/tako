// @vitest-environment happy-dom
import { act, createElement, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { loadLocale, setLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import type { Routine, RoutineRun } from "@/lib/routines";
import type { WebhookTrigger } from "@/lib/webhooks";
import { emptyRightSide, frontTab, openTabs } from "@/state/right-side";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, reducer, type Action, type AppState, type Bot } from "@/state/store";
import { LIST_CHANGED_FRAME } from "../../../../../../packages/shared/list-changes";
import { BotRoutines } from "./BotRoutines";
import { RoutineTab } from "./RoutineTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const now = Date.now();
const scout: Bot = { id: "scout", threadId: "main", name: "Scout", title: "", description: "", color: "green", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
  notifications: true, unread: false, messages: [], tasks: [{ threadId: "work", title: "Inbox" }] } as unknown as Bot;
const routine: Routine = { id: "r1", name: "Morning summary", prompt: "Summarize my inbox.", target: "bot", botId: "scout", runOn: "here", enabled: true, durationMinutes: 30, createdAt: 1, updatedAt: 1,
  schedule: { type: "daily", time: "09:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }, nextRunAt: now + 3_600_000 };
const hourly: Routine = { ...routine, schedule: { type: "interval", everyMinutes: 60, anchorAt: 1 } };
const webhook: WebhookTrigger = { id: "h1", endpointId: "wh_abc", name: "Sales leads", prompt: "Draft a reply.", botId: "scout", runOn: "here", enabled: true, createdAt: 1, updatedAt: 1, deliveryCount: 0 };
const run = (id: string, status: RoutineRun["status"], extra: Partial<RoutineRun> = {}): RoutineRun => ({ id, routineId: "r1", routineName: "Morning summary", target: "bot", botId: "scout", runOn: "here",
  scheduledFor: now - 60_000, startedAt: now - 60_000, status, manual: false, threadId: "work", createdAt: now - 60_000, ...extra });

const forecast = { runsPerWeek: 7, perRunUsd: null, weekUsd: null, shareOfWeek: null, warnings: [], spentUsd: 0, usage: { week: { runs: 0, usd: 0, tokens: 0 }, month: { runs: 0, usd: 0, tokens: 0 } } };

type Answer = (body: Record<string, unknown>) => unknown;
let root: Root;
let state: AppState;
let update: (action: Action) => void;
let sent: Action[];
let writes: Array<[string, unknown]>;
let answers: Record<string, Answer>;
const refuse = (why: string): Answer => () => new Response(JSON.stringify({ error: why }), { status: 400 });

function App({ start }: { start: AppState }) {
  const [current, dispatch] = useReducer(reducer, start);
  state = current;
  update = dispatch;
  const tab = frontTab(current.rightSide!, current.selectedId);
  const value = { state: current, dispatch: (action: Action) => { sent.push(action); dispatch(action); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  return createElement(BotEditorStore, { value, children: tab?.kind === "routine" ? createElement(RoutineTab, { tab, key: tab.routineId }) : createElement(BotRoutines, { bot: current.bots[0]! }) });
}

beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  sent = [];
  writes = [];
  answers = {
    "GET /api/devices": () => ({ devices: [] }),
    "GET /api/waits": () => ({ waits: [] }),
    "GET /api/routines/r1/forecast": () => forecast,
    "GET /api/routines/r2/forecast": () => forecast,
    "PATCH /api/routines/r1": (change) => ({ routine: { ...state.routines.find(({ id }) => id === "r1"), ...change } }),
    "PATCH /api/webhooks/h1": (change) => ({ webhook: { ...state.webhooks[0], ...change } }),
  };
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (path, init) => {
    const ask = `${init?.method ?? "GET"} ${String(path)}`;
    const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
    if (init?.method) writes.push([ask, body]);
    const answer = await answers[ask]?.(body) ?? {};
    return answer instanceof Response ? answer : new Response(JSON.stringify(answer));
  }));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = ""; });

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const click = async (one: HTMLElement) => { await act(async () => one.click()); await settle(); };
const said = (one: Element) => one.getAttribute("aria-label") ?? one.textContent?.trim() ?? "";
const named = (name: string) => {
  const one = [...document.querySelectorAll<HTMLElement>("button, input, textarea, [role=option], [role=menuitem]")].find((each) => said(each) === name);
  if (!one) throw new Error(`Nothing here is called "${name}": ${[...document.querySelectorAll("button, input, textarea")].map(said).join(" | ")}`);
  return one as HTMLInputElement;
};
const press = (name: string) => click(named(name));
const pick = async (field: string, choice: string) => { await press(field); await press(choice); };
const text = () => document.body.textContent ?? "";
const alerts = () => [...document.querySelectorAll("[role=alert]")].map((one) => one.textContent);
async function type(name: string, value: string) {
  const field = named(name);
  await act(async () => {
    field.focus();
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const leave = async () => { await act(async () => (document.activeElement as HTMLElement).blur()); await settle(); };

async function open(given: Partial<AppState> = {}, name = "Morning summary") {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const start: AppState = { ...initialState, hydrated: true, connected: true, bots: [scout], selectedId: "scout", rightSide: emptyRightSide, routines: [routine], routinesLoadState: "ready", ...given };
  await act(async () => root.render(createElement(App, { start })));
  await settle();
  await click([...document.querySelectorAll("button")].find((one) => said(one).startsWith(`${name},`))!);
  writes = [];
}
const tabs = () => openTabs(state.rightSide!, state.selectedId).map((tab) => ("name" in tab ? tab.name : tab.kind));

describe("a routine's tab", () => {
  it("opens from the bot's list beside the chat, once, with what the routine does", async () => {
    await open();
    expect(state.activeView).toBe("chat");
    expect(named("Name").value).toBe("Morning summary");
    expect(named("What to do").value).toBe("Summarize my inbox.");
    await act(async () => update({ type: "frontTab", id: "bot" }));
    await act(async () => update({ type: "openRoutine", routineId: "r1" }));
    expect(tabs()).toEqual(["bot", "Morning summary"]);
    expect(named("Name").value).toBe("Morning summary");
  });

  it.each<[string, Routine, () => Promise<void>, Partial<Routine> | object]>([
    ["how often it runs", routine, () => pick("Runs", "Every weekday"), { schedule: { type: "daily", time: "09:00", weekdays: [1, 2, 3, 4, 5] } }],
    ["the time", routine, async () => { await type("Time", "7:30 AM"); await leave(); }, { schedule: { type: "daily", time: "07:30", weekdays: [0, 1, 2, 3, 4, 5, 6] } }],
    ["the hours it may run in", hourly, () => pick("Only between", "7:00 AM"), { schedule: { type: "interval", everyMinutes: 60, anchorAt: 1, window: { start: "07:00", end: "23:00" } } }],
    ["running at any time again", { ...hourly, schedule: { ...hourly.schedule, window: { start: "07:00", end: "23:00" } } as Routine["schedule"] }, () => pick("Start time", "Any time"), { schedule: { type: "interval", everyMinutes: 60, anchorAt: 1, window: null } }],
    ["how late it may start", routine, async () => { await press("MoreAI, weekly cap, late start, address"); await type("Start late up to (minutes)", "45"); await leave(); }, { catchUpMinutes: 45 }],
  ])("saves %s at once, on its own", async (_what, given, change, saved) => {
    await open({ routines: [given] });
    await change();
    expect(writes).toEqual([["PATCH /api/routines/r1", saved]]);
    expect(alerts()).toEqual([]);
  });

  it("stops offering a run once its bot is archived, and says when it resumes", async () => {
    await open({ routines: [{ ...routine, enabled: false, nextRunAt: null }] });
    expect(text()).toContain("Run now");
    expect(text()).not.toContain("Resumes when unarchived");
    await act(async () => update({ type: "botPatched", bot: { ...scout, hidden: true, pausedByArchive: ["routine:r1"] } }));
    expect(text()).toContain("Resumes when unarchived");
    expect(text()).not.toContain("Run now");
    await press("Routine actions");
    expect([...document.querySelectorAll("[role=menuitem]")].map(said)).toEqual(["Duplicate", "Delete"]);
  });

  it("offers nothing on an archived bot's routine that is refused until it is unarchived", async () => {
    await open({ routines: [{ ...routine, enabled: false, nextRunAt: null }] });
    const turnedOff = () => [document.querySelector<HTMLButtonElement>("[role=switch]")!, named("Get address")].map((one) => (one as HTMLButtonElement).disabled);
    await click(document.querySelector<HTMLElement>("[data-routine-row=more]")!);
    expect(turnedOff()).toEqual([false, false]);
    await act(async () => update({ type: "botPatched", bot: { ...scout, hidden: true } }));
    expect(turnedOff()).toEqual([true, true]);
    await act(async () => update({ type: "botPatched", bot: { ...scout, hidden: false } }));
    expect(turnedOff()).toEqual([false, false]);
  });

  it("gives an archived bot's finished one-time routine a new time without switching it on", async () => {
    await open({ routines: [{ ...routine, enabled: false, nextRunAt: null, schedule: { type: "once", at: now + 3_600_000 } }] });
    await act(async () => update({ type: "botPatched", bot: { ...scout, hidden: true } }));
    await act(async () => update({ type: "routinePatched", routine: { ...routine, enabled: false, nextRunAt: null, updatedAt: 2, schedule: { type: "once", at: now - 60_000 } } }));
    await pick("Runs", "Every day");
    expect(writes.map(([ask, change]) => [ask, Object.keys(change as object)])).toEqual([["PATCH /api/routines/r1", ["schedule"]]]);
  });

  it("goes back to the saved choice and says why when a change is refused", async () => {
    await open();
    answers["PATCH /api/routines/r1"] = refuse("That schedule isn't allowed");
    await pick("Runs", "Every weekday");
    expect(alerts()).toEqual(["That schedule isn't allowed"]);
    expect(named("Runs").textContent).toBe("Every day");
  });

  it("keeps unsaved words while another tab is in front, and saves them only with Save", async () => {
    await open();
    await type("What to do", "Summarize only what is urgent.");
    await leave();
    await act(async () => update({ type: "frontTab", id: "bot" }));
    await act(async () => update({ type: "openRoutine", routineId: "r1" }));
    expect(named("What to do").value).toBe("Summarize only what is urgent.");
    expect(writes).toEqual([]);
    await press("Save");
    expect(writes).toEqual([["PATCH /api/routines/r1", { name: "Morning summary", prompt: "Summarize only what is urgent." }]]);
    expect(text()).not.toContain("Cancel");
  });

  it("puts the saved words back with Cancel, and refuses to save none", async () => {
    await open();
    await type("What to do", "  ");
    await press("Save");
    expect(alerts()).toEqual(["Say what it should do."]);
    expect(writes).toEqual([]);
    await press("Cancel");
    expect(named("What to do").value).toBe("Summarize my inbox.");
  });

  it("keeps a schedule no choice can say until another is picked", async () => {
    await open({ routines: [{ ...routine, schedule: { type: "cron", expression: "0 9 1 * *", timeZone: "UTC" } }] });
    await type("Name", "Monthly summary");
    await press("Save");
    expect(writes).toEqual([["PATCH /api/routines/r1", { name: "Monthly summary", prompt: "Summarize my inbox." }]]);
    expect(tabs()).toEqual(["bot", "Monthly summary"]);
  });

  it("asks before it deletes, then closes the tab", async () => {
    await open();
    await press("Routine actions");
    await press("Delete");
    expect(writes).toEqual([]);
    await press("Delete");
    expect(writes).toEqual([["DELETE /api/routines/r1", {}]]);
    expect(tabs()).toEqual(["bot"]);
  });

  it("opens a paused copy in a tab of its own", async () => {
    await open();
    answers["POST /api/routines"] = (copy) => ({ routine: { ...copy, id: "r2", nextRunAt: null, createdAt: now, updatedAt: now } });
    await press("Routine actions");
    await press("Duplicate");
    expect(writes).toEqual([["POST /api/routines", expect.objectContaining({ name: "Morning summary copy", enabled: false })]]);
    expect(tabs()).toEqual(["bot", "Morning summary", "Morning summary copy"]);
    expect(text()).toContain("Paused");
  });

  it("offers no second run while one is under way", async () => {
    await open({ routineRuns: [run("busy", "running")] });
    expect(named("Run now").disabled).toBe(true);
    await act(async () => update({ type: "routineRunPatched", run: run("busy", "completed")}));
    expect(named("Run now").disabled).toBe(false);
  });

  it("shows what a run asks, and Answer opens the chat it asks in", async () => {
    await open({ routineRuns: [run("asks", "waiting", { attention: "Which inbox should I read?" })] });
    expect(document.querySelector("[role=status]")!.textContent).toContain("Which inbox should I read?");
    sent = [];
    await press("Answer");
    expect(sent).toContainEqual({ type: "switchTask", botId: "scout", threadId: "work" });
  });

  it("says in words that a run failed, and marks it seen", async () => {
    await open({ routineRuns: [run("bad", "failed", { error: "The inbox could not be reached." }), run("good", "completed", { output: "Three new emails." })] });
    const [bad, good] = ["bad", "good"].map((id) => document.querySelector(`[data-routine-run="${id}"]`)!.textContent);
    expect(bad).toMatch(/failed/i);
    expect(good).toContain("Three new emails.");
    expect(good).not.toMatch(/failed/i);
    expect(sent).toContainEqual({ type: "markRoutineRunSeen", runId: "bad" });
  });

  it("lists the last three past runs as a time and a line nobody can press, and the rest behind Show all", async () => {
    answers["GET /api/routines/r1/forecast"] = () => ({ ...forecast, usage: { week: { runs: 5, usd: 0.75, tokens: 1 }, month: { runs: 5, usd: 0.75, tokens: 1 } } });
    const old = Array.from({ length: 5 }, (_, i) => run(`old-${i}`, "completed", { output: `Report ${i}.`, startedAt: now - (i + 1) * 60_000 }));
    await open({ routineRuns: [run("busy", "running", { startedAt: now }), ...old] });
    const rows = () => [...document.querySelectorAll<HTMLElement>("[data-routine-run]")];
    expect(rows().map((row) => row.querySelector("time")!.nextSibling!.textContent)).toEqual(["Report 0.", "Report 1.", "Report 2."]);
    expect(rows().some((row) => row.closest("button, a") || row.querySelector("button, a") || row.textContent!.includes("$"))).toBe(false);
    await press("Show all 5");
    expect(rows()).toHaveLength(5);
    expect(text()).not.toContain("Show all");
  });

  it("warns about a routine that uses far more than usual, and slows it with one press", async () => {
    answers["GET /api/routines/r1/forecast"] = () => ({ runsPerWeek: 168, perRunUsd: 0.02, weekUsd: 3.4, shareOfWeek: null, warnings: ["spike"], spentUsd: 2, usage: { week: { runs: 96, usd: 1.92, tokens: 1 }, month: { runs: 300, usd: 6, tokens: 1 } } });
    await open({ routines: [hourly], routineRuns: [run("good", "completed", { output: "Three new emails." })] });
    expect(document.querySelector("[role=status]")!.textContent).toContain("Used far more today than it usually does.");
    expect(text()).toContain("$1.92");
    expect(text()).toContain("$6.00");
    await press("Run less often");
    expect(writes).toEqual([["PATCH /api/routines/r1", { schedule: { type: "interval", everyMinutes: 120, anchorAt: 1 } }]]);
  });

  it("shows no amounts beside an empty list of runs", async () => {
    answers["GET /api/routines/r1/forecast"] = () => ({ ...forecast, usage: { week: { runs: 0, usd: 0, tokens: 0 }, month: { runs: 9, usd: 6, tokens: 1 } } });
    await open();
    expect(text()).toContain("It hasn't run yet.");
    expect(text()).not.toContain("$6.00");
  });

  it("names the archived bot a webhook belongs to, and offers no other archived bot", async () => {
    await open({ webhooks: [webhook], bots: [scout, { ...scout, id: "atlas", name: "Atlas", hidden: true }] }, "Sales leads");
    await act(async () => update({ type: "botPatched", bot: { ...scout, hidden: true } }));
    const owner = document.querySelector<HTMLElement>("[data-routine-row=bot] button")!;
    expect(owner.textContent).toBe("Scout");
    await click(owner);
    expect([...document.querySelectorAll("[role=option]")].map(said)).toEqual(["Scout"]);
  });

  it("offers where to run and how many runs may wait only for a webhook that starts runs", async () => {
    const settings = () => [...document.querySelectorAll("[data-routine-card=settings] [data-routine-row]")].map((row) => row.getAttribute("data-routine-row"));
    await open({ webhooks: [{ ...webhook, delivery: "post" }] }, "Sales leads");
    expect(settings()).toEqual(["address", "bot", "events"]);
  });

  it("shows a webhook's settings and its refused deliveries without what was in them", async () => {
    const refused = { id: "a1", webhookId: "h1", receivedAt: now, outcome: "rejected" as const, statusCode: 400, reason: "Invalid JSON webhook body", preview: "PRIVATE-BODY" };
    await open({ webhooks: [webhook], webhookAttempts: [refused] }, "Sales leads");
    expect(text()).toContain("Refused: not valid JSON");
    expect(text()).not.toContain("PRIVATE-BODY");
    await type("Only accept these kinds", "push, release");
    await leave();
    expect(writes).toEqual([["PATCH /api/webhooks/h1", { eventTypes: ["push", "release"] }]]);
  });

  it("says so when the routine is gone", async () => {
    await open();
    await act(async () => update({ type: "routineDeleted", routineId: "r1" }));
    expect(text()).toBe("This routine was deleted.");
  });

  it("says in the app's language that the address could not be copied", async () => {
    await loadLocale("de");
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("refused"));
    answers["GET /api/webhooks/h1/address"] = () => ({ credential: { url: "https://tako.example/hook", secret: "s", endpointId: "wh_abc" } });
    await open({ webhooks: [webhook] }, "Sales leads");
    await click(document.querySelector<HTMLElement>("[data-routine-action=address]")!);
    expect(alerts()).toEqual(["Kopieren fehlgeschlagen"]);
  });

  it.each<[string, string, boolean]>([
    ["longer", "Summarize my inbox and calendar. Skip newsletters.", false],
    ["back to what they were", "Summarize my inbox.", false],
    ["back to what they were after switching tabs", "Summarize my inbox.", true],
  ])("keeps the words typed while a save is on its way, %s, and saves them next", async (_how, typed, switchesTabs) => {
    await open();
    const save = answers["PATCH /api/routines/r1"]!;
    let answer = () => {};
    answers["PATCH /api/routines/r1"] = (change) => new Promise((resolve) => { answer = () => resolve(save(change)); });
    await type("What to do", "Summarize my inbox and calendar.");
    await press("Save");
    if (switchesTabs) {
      await act(async () => update({ type: "frontTab", id: "bot" }));
      await act(async () => update({ type: "openRoutine", routineId: "r1" }));
    }
    await type("What to do", typed);
    await act(async () => answer());
    const see = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check(); });
    await see(() => expect(named("Save").disabled).toBe(false));
    expect(named("What to do").value).toBe(typed);

    answers["PATCH /api/routines/r1"] = save;
    await press("Save");
    await see(() => expect(() => named("Save")).toThrow());
    expect(named("What to do").value).toBe(typed);
    await act(async () => update({ type: "frontTab", id: "bot" }));
    await act(async () => update({ type: "openRoutine", routineId: "r1" }));
    expect(named("What to do").value).toBe(typed);
  });

  it.each([
    ["the computer it names", 'await tako("run_command", { device: "d2", command: "ls" })', "Shop PC, with a script"],
    ["the bot's own computer when it names none", 'await tako("run_command", { command: "ls" })', "Studio, with a script"],
    ["a computer kept in a variable", 'const pc = "Shop PC"; await tako("run_command", { device: pc, command: "ls" })', "Shop PC, with a script"],
    ["both computers", 'await tako("run_command", { command: "ls" }); const device = "Shop PC"; await tako("run_command", { command: "ls", device })', "Studio, Shop PC, with a script"],
    ["none when the variable changes on the way", 'let pc = "Shop PC"; pc = "Studio"; await tako("run_command", { device: pc, command: "ls" })', "With a script"],
    ["none it can't be sure of", 'for (const device of all) await tako("run_command", { device, command: "ls" })', "With a script"],
  ])("says what a script looks for and on which computer: %s", async (_what, code, where) => {
    answers["GET /api/devices"] = () => ({ devices: [{ id: "d1", name: "Studio", self: true }, { id: "d2", name: "Shop PC", self: false }] });
    await open({ routines: [{ ...hourly, probe: { kind: "script", url: "", says: "New messages from Rosa", code } }] });
    expect(text()).toContain("New messages from Rosa");
    expect(text()).toContain(where);
  });

  it("also names the computer of a script that posts what it finds", async () => {
    await open({ routines: [{ ...hourly, probe: { kind: "script", url: "", says: "Prices", post: true, code: 'await tako("run_command", { device: "Shop PC", command: "ls" })' } }] });
    expect(text()).toContain("Shop PC, posts what a script returns");
  });

  it("asks once what an event's setting can be, and has the choices at once when the tab opens again", async () => {
    const event = { app: "github", name: "pull_request", says: "When a pull request opens", input: { repo: "tako" }, shown: [{ label: "Repository", value: "tako", field: "repo" }] };
    const asksForChoices = "GET /api/routines/r1/event-choices?field=repo";
    answers[asksForChoices] = () => ({ choices: [{ label: "tako", value: "tako" }, { label: "docs", value: "docs" }] });
    await open({ routines: [{ ...routine, probe: { event } } as unknown as Routine] });
    const look = () => act(async () => named("Repository").focus());
    const asked = () => vi.mocked(fetch).mock.calls.filter(([path]) => asksForChoices.endsWith(String(path))).length;
    await look();
    await settle();
    await act(async () => update({ type: "frontTab", id: "bot" }));
    await act(async () => update({ type: "openRoutine", routineId: "r1" }));
    await look();
    await press("Repository");
    expect(named("docs")).toBeDefined();
    expect(asked()).toBe(1);
  });

  describe("what it costs", () => {
    const spent = (usd: number) => ({ ...forecast, usage: { week: { runs: 1, usd, tokens: 1 }, month: { runs: 1, usd, tokens: 1 } } });
    const asked = () => vi.mocked(fetch).mock.calls.filter(([path]) => String(path).endsWith("/forecast")).length;
    const settled = () => act(() => new Promise<void>((done) => { setTimeout(done, 120); }));
    const usageChanged = () => act(async () => publishLiveFrame({ kind: LIST_CHANGED_FRAME, list: "usage" }));
    const leaveTab = () => act(async () => update({ type: "frontTab", id: "bot" }));
    const openAgain = () => act(async () => update({ type: "openRoutine", routineId: "r1" }));
    const ran = { routineRuns: [run("good", "completed", { output: "Three new emails." })] };

    it("shows at once when the tab opens again, and is asked only once", async () => {
      answers["GET /api/routines/r1/forecast"] = () => spent(0.75);
      await open(ran);
      await leaveTab();
      await openAgain();
      expect(text()).toContain("$0.75");
      await settled();
      expect(asked()).toBe(1);
    });

    it("is asked again after the bot used more while the tab was closed, with the old amount up meanwhile", async () => {
      answers["GET /api/routines/r1/forecast"] = () => spent(0.75);
      await open(ran);
      await leaveTab();
      answers["GET /api/routines/r1/forecast"] = () => spent(0.9);
      await usageChanged();
      await settled();
      expect(asked()).toBe(1);
      await openAgain();
      await settled();
      expect(text()).toContain("$0.90");
      expect(asked()).toBe(2);
    });

    it("stays up when it can't be asked again", async () => {
      answers["GET /api/routines/r1/forecast"] = () => spent(0.75);
      await open(ran);
      answers["GET /api/routines/r1/forecast"] = refuse("not now");
      await usageChanged();
      await settled();
      expect(asked()).toBe(2);
      expect(text()).toContain("$0.75");
    });

    it("takes no new weekly cap until the one that is set is known, and says when it could not load", async () => {
      answers["GET /api/routines/r1/forecast"] = refuse("not now");
      await open();
      await press("MoreAI, weekly cap, late start, address");
      expect(() => named("Weekly cap")).toThrow();
      expect(alerts()).toEqual(["Couldn't check what this routine costs.", "Couldn't load this."]);
      let answer = () => {};
      answers["GET /api/routines/r1/forecast"] = () => new Promise((resolve) => { answer = () => resolve({ ...forecast, capUsd: 5 }); });
      await press("Try again");
      expect(named("Weekly cap").disabled).toBe(true);
      expect(named("Weekly cap").placeholder).toBe("");
      await act(async () => answer());
      await settle();
      expect(named("Weekly cap").disabled).toBe(false);
      expect(named("Weekly cap").value).toBe("5");
      expect(alerts()).toEqual([]);
    });

    it("keeps a new weekly cap in its field, and puts the old one back with the reason when it is refused", async () => {
      let capUsd = 5;
      answers["GET /api/routines/r1/forecast"] = () => ({ ...forecast, capUsd });
      answers["PUT /api/usage/caps"] = ({ usd }) => { capUsd = usd as number; return {}; };
      await open();
      await press("MoreAI, weekly cap, late start, address");
      const cap = () => document.querySelector<HTMLInputElement>("[data-routine-row=cap] input")!;
      const typeCap = async (value: string) => { await type(said(cap()), value); await leave(); await settled(); };
      await typeCap("8");
      expect(writes).toEqual([["PUT /api/usage/caps", { kind: "routine", id: "r1", usd: 8 }]]);
      expect(cap().value).toBe("8");
      answers["PUT /api/usage/caps"] = refuse("Caps can't be changed here");
      await typeCap("9");
      expect(cap().value).toBe("8");
      expect(alerts()).toEqual(["Caps can't be changed here"]);
    });
  });
});
