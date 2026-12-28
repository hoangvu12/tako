// @vitest-environment happy-dom
import { createElement, useMemo, useReducer } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { TrackedTaskView } from "../../../../../../packages/shared/tracked-task-view";
import type { AppState, Bot, Task } from "@/state/store";

const { RightSide } = await import("@/components/organisms/right-side/RightSide");
const { TasksTab } = await import("./TasksTab");
const { publishLiveFrame } = await import("@/lib/live-events");
const { BotEditorStore, initialState, reducer } = await import("@/state/store");
const { forgetAnswers } = await import("@/state/server-data/kept-answers");
const { emptyRightSide } = await import("@/state/right-side");

const chat = (threadId: string, change: Partial<Task> = {}): Task => ({ threadId, title: threadId, createdAt: 1, ...change });
const bot = (name: string, tasks: Task[]) => ({ id: name.toLowerCase(), name, color: "blue", modelSelection: { instanceId: "fake", model: "fake" }, threadId: `${name.toLowerCase()}-main`, tasks: [chat(`${name.toLowerCase()}-main`), ...tasks], messages: [] }) as unknown as Bot;
const BOTS = [
  bot("Nova", [chat("nova-job", { title: "Venue thread" })]),
  bot("Quill", [chat("quill-job", { busy: true, activity: "working" })]),
  bot("Rivet", [chat("rivet-job", { busy: true, activity: "waiting-on-you" })]),
];

let at = 0;
const task = (botId: string, title: string, status: TrackedTaskView["status"], change: Partial<TrackedTaskView> = {}): TrackedTaskView =>
  ({ botId, key: `${botId.slice(0, 3).toUpperCase()}-${++at}`, title, status, firstLine: "", updatedAt: at, originThreadId: `${botId}-main`, ...change });
const VENUES = task("nova", "Venue shortlist", "review", { firstLine: "Three venues near the office", workerThreadId: "nova-job" });

let onServer: { tasks: TrackedTaskView[]; missingDevices?: Array<{ id: string; name: string }> };
let listFails: boolean;
let holdList: Promise<void> | null;
let heldReads: number;
let listsRead: number;
let finishRefused: { status: number; body: object } | null;
let root: Root;
let screen: HTMLElement;

function App() {
  const [state, dispatch] = useReducer(reducer, { ...initialState, hydrated: true, connected: true, selectedId: "quill", rightSide: emptyRightSide, bots: BOTS, config: { features: {} } as AppState["config"] });
  const value = useMemo(() => ({ state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }), [state]);
  const front = state.bots.find((one) => one.id === state.selectedId)!;
  return createElement(BotEditorStore, { value, children: [
    createElement("main", { key: "chat" }, `Chat with ${front.name}`),
    createElement("output", { key: "error" }, state.error),
    createElement("button", { key: "plus", onClick: () => dispatch({ type: "frontTab", id: "new" }) }, "Plus"),
    createElement("aside", { key: "side" }, createElement(RightSide, { bot: front, chatId: front.id })),
  ] });
}

beforeEach(() => {
  forgetAnswers();
  listFails = false;
  holdList = null;
  heldReads = 0;
  listsRead = 0;
  finishRefused = null;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const finished = /\/api\/bots\/(.+)\/tracked-tasks\/(.+)\/finish$/.exec(path);
    if (finished && init?.method === "POST") {
      if (finishRefused) return json(finishRefused.body, finishRefused.status);
      onServer = { ...onServer, tasks: onServer.tasks.map((one) => (one.botId === finished[1] && one.key === finished[2] ? { ...one, status: "done" as const } : one)) };
      return json({ task: onServer.tasks.find((one) => one.botId === finished[1] && one.key === finished[2])! });
    }
    if (path.endsWith("/api/tracked-tasks")) {
      listsRead++;
      const answer = listFails ? json({ error: "busy" }, 503) : json(onServer);
      if (holdList) {
        heldReads++;
        await holdList;
      }
      return answer;
    }
    if (path.endsWith("/api/auth/session")) return json({ kind: "loopback" });
    return json(path.endsWith("/api/devices") ? { devices: [] } : {});
  });
  screen = document.createElement("div");
  document.body.append(screen);
  root = createRoot(screen);
});
afterEach(() => {
  root.unmount();
  screen.remove();
  vi.unstubAllGlobals();
});

const until = <Found>(find: () => Found | null | undefined | false): Promise<Found> =>
  vi.waitFor(() => find() || expect.fail(`never showed; on screen: ${screen.textContent}`), { timeout: 2000, interval: 10 });
const button = (named: string | RegExp) => [...screen.querySelectorAll("button")].find((one) => {
  const name = one.getAttribute("aria-label") ?? one.textContent!;
  return typeof named === "string" ? name === named : named.test(name);
});
const press = async (named: string | RegExp) => { const found = await until(() => button(named)); flushSync(() => found.click()); };
const shown = () => [...screen.querySelectorAll("aside section")].map((section) => ({
  group: section.querySelector("h3")!.textContent,
  jobs: [...section.querySelectorAll("li")].map((row) => row.textContent),
}));
const showsJob = (title: string) => () => screen.querySelector("aside")!.textContent!.includes(title);

async function openTasks(answer: typeof onServer): Promise<void> {
  onServer = answer;
  flushSync(() => root.render(createElement(App)));
  await press("Plus");
  await press(/^Tasks/);
}

describe("the list of every bot's tasks", () => {
  it("groups jobs by where they stand, with one that waits for an OK under For review, and folds the closed ones", async () => {
    await openTasks({ tasks: [
      VENUES,
      task("quill", "Meeting summary", "started", { firstLine: "Two pages", workerThreadId: "quill-job" }),
      task("rivet", "Send the invoice", "started", { firstLine: "One email", workerThreadId: "rivet-job" }),
      task("nova", "Old draft", "canceled"),
      task("nova", "Shorter prompts", "queued"),
    ] });
    await until(showsJob("Venue shortlist"));
    expect(shown()).toEqual([
      { group: "For review2", jobs: ["Send the invoiceNeeds your OK · One emailRivet", "Venue shortlistThree venues near the officeNova"] },
      { group: "In progress1", jobs: ["Meeting summaryWorking · Two pagesQuill"] },
      { group: "Queued1", jobs: ["Shorter promptsNot started yetNova"] },
      { group: "Closed1", jobs: [] },
    ]);
    await press(/^Closed/);
    expect(shown().at(-1)!.jobs).toEqual(["Old draftCanceledNova"]);
  });

  it("says on the \"+\" page how many are for review, and nothing when none are", async () => {
    onServer = { tasks: [VENUES] };
    flushSync(() => root.render(createElement(App)));
    await press("Plus");
    await until(() => button("Tasks1 for review"));
    onServer = { tasks: [] };
    publishLiveFrame({ kind: "trackedTasks", botId: "nova" });
    await until(() => button("Tasks"));
  });

  it("shows a change without a reload", async () => {
    await openTasks({ tasks: [task("nova", "Venue tour", "queued")] });
    await until(showsJob("Venue tour"));
    onServer = { tasks: [...onServer.tasks, task("quill", "Seat plan", "queued")] };
    publishLiveFrame({ kind: "trackedTasks", botId: "quill" });
    await until(showsJob("Seat plan"));
    expect(shown().map(({ group }) => group)).toEqual(["Queued2"]);
  });

  it("shows the list at once when opened again, asks nothing, and catches up with what changed while it was closed", async () => {
    await openTasks({ tasks: [task("nova", "Venue tour", "queued")] });
    await until(showsJob("Venue tour"));
    const reopen = () => {
      root.unmount();
      root = createRoot(screen);
      flushSync(() => root.render(createElement(BotEditorStore, { value: { state: { ...initialState, bots: BOTS }, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }, children: createElement(TasksTab) })));
    };
    listsRead = 0;
    reopen();
    expect(screen.textContent).toContain("Venue tour");
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(listsRead).toBe(0);

    root.unmount();
    onServer = { tasks: [task("quill", "Seat plan", "queued")] };
    publishLiveFrame({ kind: "trackedTasks", botId: "quill" });
    reopen();
    expect(screen.textContent).toContain("Venue tour");
    await until(() => screen.textContent!.includes("Seat plan"));
    expect(listsRead).toBe(1);
  });

  it("finishes a task for review with its check, and offers no check for any other", async () => {
    await openTasks({ tasks: [VENUES, task("rivet", "Send the invoice", "started", { workerThreadId: "rivet-job" }), task("nova", "Shorter prompts", "queued")] });
    await until(showsJob("Venue shortlist"));
    expect([...screen.querySelectorAll("button")].map((one) => one.getAttribute("aria-label")).filter((name) => name?.startsWith("Mark"))).toEqual(["Mark “Venue shortlist” as done"]);
    listFails = true;
    await press("Mark “Venue shortlist” as done");
    await until(() => shown().some(({ group }) => group === "Closed1"));
    expect(shown()[0]!.jobs).toEqual(["Send the invoiceNeeds your OKRivet"]);
  });

  it("keeps a task finished when a list asked for before the finish answers after it", async () => {
    await openTasks({ tasks: [VENUES] });
    await until(showsJob("Venue shortlist"));
    let answerList = () => {};
    holdList = new Promise((resolve) => { answerList = resolve; });
    publishLiveFrame({ kind: "trackedTasks", botId: "quill" });
    await until(() => heldReads === 1);
    await press("Mark “Venue shortlist” as done");
    await until(() => shown()[0]?.group === "Closed1");
    holdList = null;
    listFails = true;
    answerList();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(shown().map(({ group }) => group)).toEqual(["Closed1"]);
  });

  it("asks for the OK of a job already up for review while its own helper waits for it, whatever its bot's chat waits for", async () => {
    await openTasks({ tasks: [
      task("rivet", "Send the invoice", "review", { workerThreadId: "rivet-job" }),
      task("rivet", "Sort the receipts", "review", { firstLine: "Sorted by month", originThreadId: "rivet-job" }),
    ] });
    await until(showsJob("Send the invoice"));
    expect(shown()).toEqual([{ group: "For review2", jobs: ["Send the invoiceNeeds your OKRivet", "Sort the receiptsSorted by monthRivet"] }]);
    expect(button("Mark “Send the invoice” as done")).toBeUndefined();
    expect(button("Mark “Sort the receipts” as done")).toBeDefined();
  });

  it("moves a task that was finished elsewhere to where it belongs without an error, and says why any other finish failed", async () => {
    await openTasks({ tasks: [VENUES] });
    await until(showsJob("Venue shortlist"));
    finishRefused = { status: 409, body: { error: "This bot is on Studio" } };
    await press("Mark “Venue shortlist” as done");
    await until(() => screen.querySelector("output")!.textContent === "This bot is on Studio");
    expect(shown().map(({ group }) => group)).toEqual(["For review1"]);
    onServer = { tasks: [{ ...VENUES, status: "canceled" }] };
    finishRefused = { status: 409, body: { error: "only a task waiting for review can be finished", notForReview: true } };
    await press("Mark “Venue shortlist” as done");
    await until(() => shown().some(({ group }) => group === "Closed1"));
    expect(screen.querySelector("output")!.textContent).toBe("This bot is on Studio");
  });

  it("opens the job's chat beside its own bot, and keeps the Tasks tab", async () => {
    await openTasks({ tasks: [VENUES] });
    await press(/^Venue shortlist/);
    expect(screen.querySelector("main")!.textContent).toBe("Chat with Nova");
    const tabs = await until(() => {
      const names = [...screen.querySelectorAll("[role=tab]")].map((tab) => `${tab.textContent}${tab.getAttribute("aria-selected") === "true" ? " in front" : ""}`);
      return names.includes("Venue thread in front") && names;
    });
    expect(tabs).toEqual(["Nova", "Venue thread in front", "Tasks"]);
  });

  it("keeps the others' tasks when a device doesn't answer, and names the device", async () => {
    await openTasks({ tasks: [VENUES], missingDevices: [{ id: "d2", name: "Studio" }] });
    await until(showsJob("Studio can't be reached"));
    expect(shown().map(({ group }) => group)).toEqual(["For review1"]);
  });

  it("says what appears here when there are no tasks", async () => {
    await openTasks({ tasks: [] });
    await until(() => screen.querySelector("[role=status]")?.textContent === "When a bot takes on a bigger job, it shows up here.");
  });
});
