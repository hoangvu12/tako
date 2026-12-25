// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { createThreadFrames } from "../../../server/host/thread-frames";
import { StoreProvider, useStore } from "./store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Thread = { threadId: string; title: string; createdAt: number; busy: boolean; unread: boolean };
const thread = (threadId: string, extra: Partial<Thread> = {}): Thread => ({ threadId, title: threadId, createdAt: 1, busy: false, unread: false, ...extra });
const row = (id: string, tasks: Thread[]) => ({ id, threadId: tasks[0]!.threadId, name: id, title: "", description: "Keeps the weekly numbers together", notifications: true, unread: false, color: "green", avatarUrl: null, modelSelection: { instanceId: "fake", model: "m" }, tasks });

class FixtureEventSource {
  static opened: FixtureEventSource[] = [];
  onmessage: ((event: { data: string; lastEventId: string }) => void) | null = null;
  constructor() { FixtureEventSource.opened.push(this); }
  close() {}
}

let store: ReturnType<typeof useStore>;
let root: Root;
let sent: number;
let kinds: string[];
let bots: ReturnType<typeof row>[];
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

beforeEach(async () => {
  localStorage.clear();
  sent = 0;
  kinds = [];
  bots = [row("front", [thread("front-chat")]), row("ada", [thread("chat"), thread("report", { busy: true }), thread("count", { busy: true })]), row("bo", [thread("bo-chat"), thread("bo-job", { busy: true })])];
  noteSentAndShorten = createThreadFrames((id) => ({ kind: "bot", bot: bots.find((bot) => bot.id === id)! }), () => false);
  vi.stubGlobal("EventSource", FixtureEventSource);
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => init?.method === "POST" && path.endsWith("/projects")
    ? new Promise<Response>((resolve) => { slowAnswer = (body) => resolve(new Response(JSON.stringify(body))); })
    : Promise.resolve(new Response(JSON.stringify(path.startsWith("/api/bots?") ? { bots } : path.startsWith("/api/transcripts") ? { threads: [] } : path.startsWith("/api/routines") ? { routines: [], runs: [] } : path.startsWith("/api/webhooks") ? { webhooks: [], attempts: [] } : path.startsWith("/api/instances") ? { instances: [] } : {}))));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Screen))));
  await settle();
  await receive(`data: ${JSON.stringify({ kind: "hello", resumed: false, cursor: "run:0" })}\n\n`);
  await vi.waitFor(async () => { await settle(); expect(store.state.hydrated).toBe(true); });
  for (const { id } of bots) await change(id, (now) => now);
  kinds = [];
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

it.each([["the same bot", "ada", "count"], ["another bot", "bo", "bo-job"]])("stops showing a finished thread as working, after a slow answer brought that back, once a turn of %s ends", async (_which, endsBot, endsThread) => {
  await act(async () => store.dispatch({ type: "createProject", botId: "ada", name: "Numbers" }));
  const asItWas = bots.find((bot) => bot.id === "ada")!;
  await patch("ada", "report", { busy: false });
  await patch("ada", "report", { unread: true });
  expect(held("ada", "report")).toMatchObject({ busy: false, unread: true });

  slowAnswer({ bot: asItWas, project: { id: "p1", name: "Numbers" } });
  await settle();
  expect(held("ada", "report")).toMatchObject({ busy: true, unread: false });
  await patch("ada", "chat", { title: "Renamed" });
  expect(held("ada", "report")).toMatchObject({ busy: true, unread: false });

  await patch(endsBot, endsThread, { busy: false });
  expect(held(endsBot, endsThread)).toMatchObject({ busy: false });
  expect(held("ada", "report")).toMatchObject({ busy: false, unread: true });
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
