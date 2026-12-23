// @vitest-environment happy-dom
import { createElement, type Dispatch } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { StoreProvider, useStore, type Action, type AppState, type Bot, type Message } from "./store";

class FixtureEventSource {
  static current: FixtureEventSource;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor() { FixtureEventSource.current = this; }
  close() {}
  send(frame: object) { this.onmessage?.({ data: JSON.stringify(frame) }); }
}

const line = (id: string): Message => ({ id, at: 1, role: "user", kind: "text", text: id, parentId: null });
const tasks = ["a", "b"].map(threadId => ({ threadId, title: threadId, createdAt: 1 }));
const bot = (threadId: string, id = threadId): Bot => ({
  id: "bot", threadId, name: "Fixture", title: "", description: "", notifications: false,
  unread: false, color: "green", modelSelection: { instanceId: "fake", model: "fixture" },
  tasks, messages: [line(id)], activeLeafId: id,
});
const other: Bot = { ...bot("a", "snapshot"), id: "other", threadId: "other-a", tasks: tasks.map((task) => ({ ...task, threadId: `other-${task.threadId}` })) };
const json = (body: unknown) => new Response(JSON.stringify(body));
const deferred = () => {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
};

let state!: AppState;
let dispatch!: Dispatch<Action>;
function Probe() {
  ({ state, dispatch } = useStore());
  return null;
}
let root: Root;
let container: HTMLDivElement;
let snapshot: ReturnType<typeof deferred>;
let switchResponse: ReturnType<typeof deferred> | undefined;
let newTaskResponse: ReturnType<typeof deferred> | undefined;
let snapshots: number;
let sends: unknown[];
const shown = () => state.bots[0]!;
const resync = async () => {
  FixtureEventSource.current.send({ kind: "hello", resumed: false, cursor: "fixture:0" });
  await vi.waitFor(() => expect(snapshots).toBe(2));
};
const applySnapshot = async (threadId = "a", taskIds = ["a", "b"]) => {
  const incomingBot = bot(threadId, "snapshot");
  incomingBot.tasks = incomingBot.tasks?.filter(task => taskIds.includes(task.threadId));
  snapshot.resolve(json({ bots: [incomingBot, other], sections: ["resynced"] }));
  await vi.waitFor(() => expect(state.sections).toEqual(["resynced"]));
};
const switchBot = async (threadId: string) => {
  flushSync(() => dispatch({ type: "switchTask", botId: "bot", threadId }));
  await vi.waitFor(() => expect(shown().messages[0]?.id).toBe(`fresh-${threadId}`));
};

beforeEach(async () => {
  snapshots = 0;
  sends = [];
  snapshot = deferred();
  switchResponse = undefined;
  newTaskResponse = undefined;
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, String(value)); },
    removeItem: (key: string) => { stored.delete(key); }, clear: () => stored.clear(),
  });
  vi.stubGlobal("EventSource", FixtureEventSource);
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (path.startsWith("/api/bots?")) {
      snapshots++;
      return snapshots === 1 ? json({ bots: [bot("a"), other] }) : snapshot.promise;
    }
    const task = path.match(/^\/api\/bots\/bot\/tasks\/([ab])/);
    if (task) return switchResponse?.promise ?? json({ bot: bot(task[1]!, `fresh-${task[1]}`) });
    if (path === "/api/bots/bot/tasks") return newTaskResponse?.promise ?? json({});
    if (path.startsWith("/api/bots/other/tasks/other-b")) return json({ bot: { ...other, threadId: "other-b", messages: [line("fresh-other-b")], activeLeafId: "fresh-other-b" } });
    if (path === "/api/bots/bot/messages") {
      // a confirmed receipt, or the send is asked again and lands in a later test's sends
      const sent = JSON.parse(String(init?.body)) as { threadId: string; sendId: string };
      sends.push(sent);
      return json({ ok: true, threadId: sent.threadId, message: { id: `sent-${sent.sendId}` } });
    }
    if (path === "/api/instances") return json({ instances: [] });
    if (path.startsWith("/api/routines?since=")) return json({ routines: [], runs: [] });
    if (path === "/api/webhooks") return json({ webhooks: [], attempts: [] });
    return json({});
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const previous = FixtureEventSource.current;
  flushSync(() => root.render(createElement(StoreProvider, null, createElement(Probe))));
  // the stream opens once the start-up read settles; this fixture's has no chat, so the snapshot is read after hello
  await vi.waitFor(() => expect(FixtureEventSource.current).not.toBe(previous));
  FixtureEventSource.current.send({ kind: "hello", resumed: false, cursor: "fixture:0" });
  await vi.waitFor(() => expect(state.hydrated).toBe(true));
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("navigation while a reconnect snapshot is in flight", () => {
  it("keeps a new thread without restoring threads the server left out", async () => {
    await resync();
    newTaskResponse = deferred();
    flushSync(() => dispatch({ type: "newTask", botId: "bot" }));
    const createdBot = bot("c", "created");
    createdBot.tasks = [...tasks, { threadId: "c", title: "Created", createdAt: 2 }];
    newTaskResponse.resolve(json({ bot: createdBot }));
    await vi.waitFor(() => expect(shown().messages[0]?.id).toBe("created"));
    await applySnapshot("a", ["a"]);

    expect(shown().threadId).toBe("c");
    expect(shown().messages.map(message => message.id)).toEqual(["created"]);
    expect(shown().tasks?.map(task => task.threadId)).toEqual(["a", "c"]);
  });

  it.each(["b", "a"])("keeps the newer %s transcript and sends to that thread", async target => {
    await resync();
    await switchBot("b");
    if (target === "a") await switchBot("a");
    await applySnapshot();

    expect(shown().threadId).toBe(target);
    expect(shown().messages.map(message => message.id)).toEqual([`fresh-${target}`]);
    expect(shown().activeLeafId).toBe(`fresh-${target}`);
    FixtureEventSource.current.send({ kind: "bot", bot: bot("a", "stale-frame") });
    flushSync(() => dispatch({ type: "send", botId: "bot", text: "Next", sendId: "next" }));
    await vi.waitFor(() => expect(sends).toHaveLength(1));
    expect(sends[0]).toMatchObject({ threadId: target, text: "Next" });
  });

  it("keeps a pending switch until its own response arrives", async () => {
    await resync();
    switchResponse = deferred();
    flushSync(() => dispatch({ type: "switchTask", botId: "bot", threadId: "b" }));
    await applySnapshot();

    expect(shown().switchingTo).toBe("b");
    switchResponse.resolve(json({ bot: bot("b", "fresh-b") }));
    await vi.waitFor(() => expect(shown().threadId).toBe("b"));
    expect(shown().messages.map(message => message.id)).toEqual(["fresh-b"]);
  });

  it("keeps the bot's conversation on screen when the server's open thread moved elsewhere", async () => {
    await resync();
    const before = shown().messages;
    await applySnapshot("b");
    expect(shown().threadId).toBe("a");
    expect(shown().messages).toBe(before);
  });

  it("accepts the server's thread once the one on screen is gone", async () => {
    await resync();
    await applySnapshot("b", ["b"]);
    expect(shown().threadId).toBe("b");
    expect(shown().messages.map(message => message.id)).toEqual(["snapshot"]);
  });

  it("refreshes an unchanged conversation while another bot switches threads", async () => {
    await resync();
    flushSync(() => dispatch({ type: "switchTask", botId: "other", threadId: "other-b" }));
    await vi.waitFor(() => expect(state.bots[1]?.threadId).toBe("other-b"));
    await applySnapshot();
    expect(shown().messages.map(message => message.id)).toEqual(["snapshot"]);
    expect(state.bots[1]?.messages.map(message => message.id)).toEqual(["fresh-other-b"]);
  });
});
