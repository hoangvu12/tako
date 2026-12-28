// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { FixtureEventSource } from "@/testing/fixture-event-source";
import { createThreadFrames } from "../../../server/host/thread-frames";
import { refreshSnapshot } from "../mobile/refresh";
import { StoreProvider, useStore } from "./store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Thread = { threadId: string; title: string; createdAt: number; busy: boolean; unread: boolean };
const thread = (threadId: string, extra: Partial<Thread> = {}): Thread => ({ threadId, title: threadId, createdAt: 1, busy: false, unread: false, ...extra });
const row = (id: string, tasks: Thread[]) => ({ id, threadId: tasks[0]!.threadId, name: id, title: "", description: "Keeps the weekly numbers together", notifications: true, unread: false, color: "green", avatarUrl: null, modelSelection: { instanceId: "fake", model: "m" }, tasks });

let store: ReturnType<typeof useStore>;
let root: Root;
let sent: number;
let kinds: string[];
let bots: ReturnType<typeof row>[];
let snapshotReads: number;
let slowAnswer: (body: object) => void;
let noteSentAndShorten: ReturnType<typeof createThreadFrames>;

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const receive = async (text: string) => {
  for (const line of text.split("\n").filter((one) => one.startsWith("data: "))) {
    kinds.push(JSON.parse(line.slice(6)).kind);
    FixtureEventSource.opened.at(-1)!.onmessage!({ data: line.slice(6), lastEventId: `run:${sent}` });
  }
  await settle();
};
const threadsHeld = (id: string) => store.state.bots.find((bot) => bot.id === id)!.tasks!;
const held = (id: string, threadId: string) => threadsHeld(id).find((task) => task.threadId === threadId);
const change = async (id: string, tasks: (now: Thread[]) => Thread[]) => {
  bots = bots.map((bot) => (bot.id === id ? { ...bot, tasks: tasks(bot.tasks) } : bot));
  const payload = { kind: "bot", bot: bots.find((bot) => bot.id === id)! };
  const whole = `id: run:${++sent}\ndata: ${JSON.stringify(payload)}\n\n`;
  await receive(noteSentAndShorten(payload, whole) ?? whole);
};
const patch = (id: string, threadId: string, extra: Partial<Thread>) => change(id, (now) => now.map((task) => (task.threadId === threadId ? { ...task, ...extra } : task)));

function Screen() {
  store = useStore();
  return null;
}

async function openPage() {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Screen))));
  await settle();
  await receive(`data: ${JSON.stringify({ kind: "hello", resumed: false, cursor: "run:0" })}\n\n`);
  await vi.waitFor(async () => { await settle(); expect(store.state.hydrated).toBe(true); });
}

beforeEach(async () => {
  localStorage.clear();
  sent = 0;
  kinds = [];
  snapshotReads = 0;
  bots = [row("front", [thread("front-chat")]), row("ada", [thread("chat"), thread("report", { busy: true }), thread("count", { busy: true })]), row("bo", [thread("bo-chat"), thread("bo-job", { busy: true })])];
  noteSentAndShorten = createThreadFrames((id) => ({ kind: "bot", bot: bots.find((bot) => bot.id === id)! }), () => false);
  vi.stubGlobal("EventSource", FixtureEventSource);
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
    if (path.startsWith("/api/bots?")) snapshotReads++;
    return init?.method === "POST" && path.endsWith("/projects")
    ? new Promise<Response>((resolve) => { slowAnswer = (body) => resolve(new Response(JSON.stringify(body))); })
    : Promise.resolve(new Response(JSON.stringify(path.startsWith("/api/bots?") ? { bots } : path.startsWith("/api/transcripts") ? { threads: [] } : path.startsWith("/api/routines") ? { routines: [], runs: [] } : path.startsWith("/api/webhooks") ? { webhooks: [], attempts: [] } : path.startsWith("/api/instances") ? { instances: [] } : {})));
  });
  await openPage();
  for (const { id } of bots) await change(id, (now) => now);
  kinds = [];
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

const askSlowly = () => act(async () => store.dispatch({ type: "createProject", botId: "ada", name: "Numbers" }));
const answerWith = async (bot: object) => {
  slowAnswer({ bot, project: { id: "p1", name: "Numbers" } });
  await settle();
};
const ada = () => bots.find((bot) => bot.id === "ada")!;

it("shows a finished thread as finished when an answer from before its end arrives after it, with nothing else happening", async () => {
  await askSlowly();
  const asItWas = ada();
  await patch("ada", "report", { busy: false, unread: true });
  expect(kinds).toEqual(["bot"]);

  await answerWith(asItWas);
  expect(held("ada", "report")).toMatchObject({ busy: false, unread: true });
  expect(kinds).toEqual(["bot"]);
});

it("keeps an edit still being saved when it reads the chats again after a late answer", async () => {
  await askSlowly();
  const asItWas = ada();
  await patch("ada", "report", { busy: false });
  await act(async () => store.dispatch({ type: "updateBot", botId: "ada", patch: { description: "Being typed" } }));
  await answerWith(asItWas);
  expect(held("ada", "report")).toMatchObject({ busy: false });
  expect(store.state.bots.find((bot) => bot.id === "ada")).toMatchObject({ description: "Being typed" });
});

it("keeps a bot deleted when an answer from before the deletion arrives after it", async () => {
  await askSlowly();
  const asItWas = ada();
  bots = bots.filter((bot) => bot.id !== "ada");
  await receive(`id: run:${++sent}\ndata: ${JSON.stringify({ kind: "bot.deleted", botId: "ada" })}\n\n`);
  await answerWith(asItWas);
  expect(store.state.bots.map((bot) => bot.id)).toEqual(["front", "bo"]);
});

function pullToRefresh(): () => Promise<void> {
  let answer!: () => void;
  const older = JSON.stringify({ bots });
  const usual = fetch;
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => { answer = () => resolve(new Response(older)); }));
  const refreshed = refreshSnapshot(store.state, store.dispatch);
  vi.stubGlobal("fetch", usual);
  return async () => {
    answer();
    await act(async () => refreshed);
    await settle();
  };
}

it("shows a finished thread as finished after a pull to refresh that was answered from before its end", async () => {
  const answerRefresh = pullToRefresh();
  await patch("ada", "report", { busy: false });
  await answerRefresh();
  expect(held("ada", "report")).toMatchObject({ busy: false });
});

it("stays in the thread started while a pull to refresh from before it was waiting for its answer", async () => {
  const answerRefresh = pullToRefresh();
  bots = bots.map((bot) => (bot.id === "ada" ? { ...bot, threadId: "fresh", tasks: [thread("fresh"), ...bot.tasks] } : bot));
  const usual = fetch;
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => path === "/api/bots/ada/tasks" ? Promise.resolve(new Response(JSON.stringify({ bot: { ...ada(), messages: [] } }))) : usual(path, init));
  await act(async () => store.dispatch({ type: "newTask", botId: "ada" }));
  await settle();
  await answerRefresh();
  expect(store.state.bots.find((bot) => bot.id === "ada")!.threadId).toBe("fresh");
  expect(held("ada", "fresh")).toBeDefined();
});

it("does not read the chats again for an answer no frame overtook, or one that changes nothing", async () => {
  const before = snapshotReads;
  await askSlowly();
  bots = bots.map((bot) => (bot.id === "ada" ? { ...bot, name: "Ada L" } : bot));
  await answerWith(ada());
  expect(store.state.bots.find((bot) => bot.id === "ada")!.name).toBe("Ada L");

  await askSlowly();
  await patch("ada", "chat", { title: "Renamed" });
  await answerWith(ada());
  expect(held("ada", "chat")).toMatchObject({ title: "Renamed" });
  expect(snapshotReads).toBe(before);
});

it("does not read the chats again when a frame comes right behind the answer it belongs to", async () => {
  const before = snapshotReads;
  await askSlowly();
  bots = bots.map((bot) => (bot.id === "ada" ? { ...bot, name: "Ada L" } : bot));
  await act(async () => {
    await answerWith(ada());
    await change("ada", (now) => now);
  });
  await settle();
  expect(store.state.bots.find((bot) => bot.id === "ada")!.name).toBe("Ada L");
  expect(snapshotReads).toBe(before);
});

it.each([["the same bot", "ada", "count"], ["another bot", "bo", "bo-job"]])("catches up on a change it missed once a turn of %s ends", async (_which, endsBot, endsThread) => {
  bots = bots.map((bot) => (bot.id === "ada" ? { ...bot, tasks: bot.tasks.map((task) => (task.threadId === "report" ? { ...task, unread: true } : task)) } : bot));
  const missed = { kind: "bot", bot: ada() };
  noteSentAndShorten(missed, `id: run:${++sent}\ndata: ${JSON.stringify(missed)}\n\n`);
  await patch("ada", "chat", { title: "Renamed" });
  expect(kinds).toEqual(["bot.threads"]);
  expect(held("ada", "report")).toMatchObject({ unread: false });

  await patch(endsBot, endsThread, { busy: false });
  expect(held(endsBot, endsThread)).toMatchObject({ busy: false });
  expect(held("ada", "report")).toMatchObject({ unread: true });
  expect(held("ada", "chat")).toMatchObject({ title: "Renamed" });
});

it("drops a deleted thread, adds a new one and follows the order from frames that carry only what changed", async () => {
  await change("ada", ([chat, report, count]) => [thread("new"), count!, report!, chat!]);
  expect(threadsHeld("ada").map((task) => task.threadId)).toEqual(["new", "count", "report", "chat"]);
  await change("ada", (now) => now.filter((task) => task.threadId !== "chat"));
  expect(threadsHeld("ada").map((task) => task.threadId)).toEqual(["new", "count", "report"]);
  expect(kinds).toEqual(["bot.threads", "bot.threads"]);
});

it("reads the chats again when a frame names a thread it does not have", async () => {
  bots = bots.map((bot) => (bot.id === "ada" ? { ...bot, tasks: [...bot.tasks, thread("missed")] } : bot));
  const { tasks, ...ada } = bots.find((bot) => bot.id === "ada")!;
  await receive(`id: run:${++sent}\ndata: ${JSON.stringify({ kind: "bot.threads", bot: { ...ada, tasks: [] }, threadIds: tasks.map((task) => task.threadId) })}\n\n`);
  await vi.waitFor(async () => { await settle(); expect(held("ada", "missed")).toBeDefined(); });
});

it("opens again in the thread that was open, not in the bot's main chat", async () => {
  await act(async () => store.dispatch({ type: "select", id: "ada" }));
  bots = bots.map((bot) => (bot.id === "ada" ? { ...bot, threadId: "report", mainThreadId: "chat" } : bot));
  await act(async () => root.unmount());
  await openPage();
  await settle();
  const opened = store.state.bots.find((bot) => bot.id === store.state.selectedId)!;
  expect([opened.id, opened.switchingTo ?? opened.threadId]).toEqual(["ada", "report"]);
});
