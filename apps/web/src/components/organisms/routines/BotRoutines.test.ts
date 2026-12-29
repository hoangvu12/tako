// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { Routine } from "@/lib/routines";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  dispatch: vi.fn(),
  api: vi.fn(async (..._args: unknown[]) => ({}) as unknown),
}));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }),
  api: (...args: unknown[]) => fixture.api(...args),
}));

const { BotRoutines } = await import("./BotRoutines");
const { forgetAnswers } = await import("@/state/server-data/kept-answers");

const now = Date.now();
const scout = { id: "bot-a", name: "Scout", color: "green", threadId: "thread-a", hidden: false, messages: [], modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, tasks: [{ threadId: "thread-r", title: "Inbox digests" }] } as unknown as Bot;
const routine: Routine = {
  id: "routine-1", name: "Morning summary", prompt: "Send me a summary of my inbox.", target: "bot", botId: "bot-a", runOn: "here", enabled: true,
  schedule: { type: "daily", time: "09:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }, durationMinutes: 30, nextRunAt: now + 3_600_000, createdAt: now, updatedAt: now,
};
const webhook = { id: "hook-1", endpointId: "wh_abc", name: "Sales form leads", prompt: "Draft a follow-up for the lead.", botId: "bot-a", runOn: "here", enabled: true, createdAt: now, updatedAt: now, deliveryCount: 1 };

let root: Root | null = null;
let container: HTMLElement;
let shownBot = scout;
const render = () => flushSync(() => root!.render(createElement(BotRoutines, { bot: shownBot })));
function mount(bot = scout) {
  shownBot = bot;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  render();
}
const row = (id: string) => container.querySelector<HTMLElement>(`[data-panel-routine="${id}"]`)!;
const writes = () => fixture.api.mock.calls.filter(([, init]) => (init as { method?: string } | undefined)?.method).map(([path, init]) => {
  const { method, body } = init as { method: string; body?: string };
  return [path, method, body ? JSON.parse(body) : undefined];
});

beforeEach(() => {
  forgetAnswers();
  fixture.api.mockReset();
  fixture.api.mockResolvedValue({ waits: [] });
  fixture.dispatch.mockReset();
  fixture.dispatch.mockImplementation((next: { type: string; routine?: Routine; routineId?: string }) => {
    const routines = fixture.state.routines as Routine[];
    if (next.type === "routinePatched") fixture.state.routines = routines.some((item) => item.id === next.routine!.id) ? routines.map((item) => (item.id === next.routine!.id ? next.routine : item)) : [...routines, next.routine];
    if (next.type === "routineDeleted") fixture.state.routines = routines.filter((item) => item.id !== next.routineId);
    if (next.type === "routinePatched" || next.type === "routineDeleted") render();
  });
  fixture.state = { hydrated: true, bots: [scout], routines: [routine], webhooks: [], webhookAttempts: [], routineRuns: [], routinesLoadState: "ready", phoneRoutineFocus: { nonce: 0 }, config: {}, instances: [] };
});
afterEach(() => { root?.unmount(); root = null; document.body.innerHTML = ""; });

describe("a bot's routines in its panel", () => {
  it("lists its routines and webhooks by name and when they run, and opens the one that is pressed", () => {
    fixture.state.webhooks = [webhook];
    mount();
    expect(row("routine-1").textContent).toBe("Morning summaryEvery day at 9\u00a0AM");
    expect(row("routine-1").querySelector("[role=switch]")!.getAttribute("aria-checked")).toBe("true");
    expect(row("hook-1").textContent).toContain("When another app sends something");
    flushSync(() => row("hook-1").querySelector<HTMLButtonElement>("button:not([role=switch])")!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "openRoutine", routineId: "hook-1", botId: "bot-a" });
  });

  it("leaves out a one-time routine that already ran or whose time passed, even one that failed, keeping one still to run or running", () => {
    const once = (id: string, at: number): Routine => ({ ...routine, id, name: id, schedule: { type: "once", at }, nextRunAt: at > now ? at : null });
    const ranRun = { id: "run-ran", routineId: "ran", routineName: "ran", target: "bot" as const, botId: "bot-a", runOn: "here" as const, scheduledFor: now - 7_200_000, status: "completed" as const, manual: false, createdAt: now - 7_200_000 };
    fixture.state.routines = [routine, once("ran", now - 7_200_000), once("passed", now - 60_000), once("later", now + 3_600_000), once("running", now - 60_000), once("failed", now - 60_000)];
    fixture.state.routineRuns = [ranRun, { ...ranRun, id: "run-live", routineId: "running", status: "running" }, { ...ranRun, id: "run-failed", routineId: "failed", status: "failed" }];
    mount();
    const listed = [...container.querySelectorAll<HTMLElement>("[data-panel-routine]")].map((el) => el.dataset.panelRoutine);
    expect(listed).toEqual(["routine-1", "later", "running"]);
  });

  it("tells what comes back when an archived bot is unarchived from what the person switched off", () => {
    const off = { enabled: false, nextRunAt: null };
    fixture.state.routines = [{ ...routine, ...off }, { ...routine, ...off, id: "routine-2" }];
    fixture.state.webhooks = [{ ...webhook, enabled: false }];
    const hints = () => ["routine-1", "routine-2", "hook-1"].map((id) => /Paused|Resumes when unarchived/.exec(row(id).textContent!)![0]);
    const pausedByArchive = ["routine:routine-1", "webhook:hook-1"];
    mount({ ...scout, hidden: true, pausedByArchive });
    expect(hints()).toEqual(["Resumes when unarchived", "Paused", "Resumes when unarchived"]);
    const pressable = () => [...container.querySelectorAll<HTMLButtonElement>("[role=switch]")].filter((one) => !one.disabled).length;
    expect(pressable()).toBe(0);
    root!.unmount();
    mount({ ...scout, pausedByArchive });
    expect(hints()).toEqual(["Paused", "Paused", "Paused"]);
    expect(pressable()).toBe(3);
  });

  it("says why beside a closed routine when turning it on is refused, and keeps it off", async () => {
    fixture.state.routines = [{ ...routine, enabled: false, nextRunAt: null }];
    fixture.api.mockImplementation(async (_path: unknown, init: unknown) => {
      if (init && (init as { method?: string }).method) throw new Error("The assigned bot no longer exists");
      return { waits: [] };
    });
    mount();
    expect(row("routine-1").textContent).toContain("Paused");
    flushSync(() => row("routine-1").querySelector<HTMLButtonElement>("[role=switch]")!.click());
    await vi.waitFor(() => expect(row("routine-1").querySelector("[role=alert]")?.textContent).toBe("The assigned bot no longer exists"));
    expect(row("routine-1").querySelector("[role=switch]")!.getAttribute("aria-checked")).toBe("false");
  });
});

describe("a bot's routines that have not loaded", () => {
  const panelText = () => container.textContent ?? "";
  const empty = "Ask Scout in the chat to do something on a schedule, or when something happens in an app";

  it("says it has none only once the list has loaded", () => {
    fixture.state.routines = [];
    fixture.state.routinesLoadState = "loading";
    mount();
    expect(panelText()).not.toContain(empty);
    expect(panelText()).toContain("Loading routines");
    fixture.state.routinesLoadState = "ready";
    render();
    expect(panelText()).toContain(empty);
  });

  it("says the list failed, not that there are none, and Try again reloads it", async () => {
    fixture.state.routines = [];
    fixture.state.routinesLoadState = "error";
    fixture.api.mockResolvedValue({ routines: [routine], runs: [], waits: [] });
    mount();
    expect(panelText()).not.toContain(empty);
    expect(container.querySelector("[role=alert]")!.textContent).toContain("Couldn't load routines");
    const retry = [...container.querySelectorAll("button")].find((button) => button.textContent === "Try again")!;
    flushSync(() => retry.click());
    await vi.waitFor(() => expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "routinesHydrated", routines: [routine], runs: [] })));
    expect(fixture.api.mock.calls.map(([path]) => String(path)).filter((path) => path.startsWith("/api/routines"))).toEqual([expect.stringMatching(/^\/api\/routines\?since=\d+$/)]);
  });

  it("still says so above the bot's webhooks when its routines failed", () => {
    fixture.state.routines = [];
    fixture.state.webhooks = [webhook];
    fixture.state.routinesLoadState = "error";
    mount();
    expect(row("hook-1")).not.toBeNull();
    expect(container.querySelector("[role=alert]")!.textContent).toContain("Couldn't load routines");
  });
});

describe("what a bot set to happen later on its own", () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const followUp = (id: string) => container.querySelector<HTMLElement>(`[data-panel-follow-up="${id}"]`);
  const again = { id: "run-again", routineId: "routine-gone", routineName: "Next likes wave", target: "bot", botId: "bot-a", runOn: "here", scheduledFor: now + 7_200_000,
    status: "queued", manual: false, againOf: "run-1", createdAt: now };
  const wait = { id: "wait-1", botId: "bot-a", threadId: "thread-a", label: "Likes on the launch post", waitsFor: { kind: "time", at: now + 3_600_000 }, until: now + 86_400_000 };

  it("lists its waits and its next runs by name with when they fire, with no routines at all, and cancels each", async () => {
    fixture.state.routines = [];
    fixture.state.routineRuns = [again, { ...again, id: "other-bot", botId: "bot-b" }];
    fixture.api.mockImplementation(async (path: unknown) => (path === "/api/waits" ? { waits: [wait, { ...wait, id: "wait-b", botId: "bot-b" }] } : {}));
    mount();
    await vi.waitFor(() => expect(followUp("wait-1")).not.toBeNull());
    expect(container.textContent).not.toContain("Ask Scout");
    expect(followUp("wait-1")!.textContent).toContain("Likes on the launch post");
    expect(followUp("run-again")!.textContent).toContain("Next likes wave");
    expect(followUp("wait-b")).toBeNull();
    expect(followUp("other-bot")).toBeNull();
    expect([...container.querySelectorAll("[data-panel-follow-up]")].map((el) => el.getAttribute("data-panel-follow-up"))).toEqual(["wait-1", "run-again"]);
    expect(followUp("wait-1")!.querySelector("[role=switch]")!.getAttribute("aria-checked")).toBe("true");
    flushSync(() => followUp("wait-1")!.querySelector<HTMLButtonElement>('button[aria-label="Cancel Likes on the launch post"]')!.click());
    flushSync(() => followUp("run-again")!.querySelector<HTMLButtonElement>("[role=switch]")!.click());
    await settle();
    expect(writes()).toEqual([["/api/waits/wait-1/cancel", "POST", undefined], ["/api/routine-runs/run-again/cancel", "POST", undefined]]);
  });

  it("lists its waits at once when the panel is opened again, and asks nothing", async () => {
    fixture.api.mockImplementation(async (path: unknown) => (path === "/api/waits" ? { waits: [wait] } : {}));
    mount();
    await vi.waitFor(() => expect(followUp("wait-1")).not.toBeNull());
    fixture.api.mockClear();
    root!.unmount();
    mount();
    expect(followUp("wait-1")).not.toBeNull();
    await settle();
    expect(fixture.api).not.toHaveBeenCalled();
  });

  it("opens a wait on its own page, and a next run on its routine's", async () => {
    fixture.state.routines = [];
    fixture.state.routineRuns = [again];
    fixture.api.mockImplementation(async (path: unknown) => (path === "/api/waits" ? { waits: [wait] } : {}));
    mount();
    await vi.waitFor(() => expect(followUp("wait-1")).not.toBeNull());
    for (const id of ["wait-1", "run-again"]) flushSync(() => followUp(id)!.querySelector<HTMLButtonElement>("button:not([role=switch])")!.click());
    expect(fixture.dispatch.mock.calls.map(([action]) => action)).toEqual([
      { type: "openTab", tab: { kind: "followUp", botId: "bot-a", waitId: "wait-1", name: "Likes on the launch post" } },
      { type: "openRoutine", routineId: "routine-gone", botId: "bot-a" },
    ]);
  });

  it("says where a routine comes from, with nothing to press, when nothing at all is scheduled", async () => {
    fixture.state.routines = [];
    mount();
    await settle();
    expect(container.textContent).toBe("RoutinesAsk Scout in the chat to do something on a schedule, or when something happens in an app");
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });

  it("lists the bot's routines with no row to add one", () => {
    mount();
    expect([...container.querySelectorAll("button:not([role=switch])")].map((button) => button.textContent)).toEqual(["Morning summaryEvery day at 9\u00a0AM"]);
  });
});
