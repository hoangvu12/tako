import { createElement, type Dispatch } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { initialState, StoreProvider, useStore, type Action } from "@/state/store";
import { installSendOutbox, type OutboxSend } from "@/state/send-outbox";
import { composeMessage } from "@/lib/composer-attachments";
import { failedComposerSends } from "@/lib/drafts";
import { OUTBOX_MAX_WAITING } from "@/state/outbox-queue";
import { createOutbox, onBackOnline, OUTBOX_MAX_AGE_MS, OUTBOX_MAX_TRIES, replayAction } from "./outbox";

function memoryPrefs() {
  const values = new Map<string, string>();
  return { values, prefs: { get: async (key: string) => values.get(key) ?? null, set: async (key: string, value: string) => { values.set(key, value); }, remove: async (key: string) => { values.delete(key); } } };
}
const send = (sendId: string, at = 1_000): OutboxSend => ({ ownerId: "bot", threadId: "thread", sendId, text: `text ${sendId}`, at });
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

afterEach(() => { initialState.bots = []; vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("outbox", () => {
  it("keeps an unsent message across a restart and sends it again with the same sendId, oldest first, one at a time", async () => {
    const { prefs } = memoryPrefs();
    const first = createOutbox(prefs, "tako.mobile.outbox.k", () => 2_000);
    await first.ready;
    first.hold(send("a"));
    first.hold(send("b"));
    expect(first.keep("a")).toBe(true);
    expect(first.keep("b")).toBe(true);
    await settle();

    const second = createOutbox(prefs, "tako.mobile.outbox.k", () => 3_000);
    const dispatched: Action[] = [];
    await second.flush((action) => { dispatched.push(action); if ("sendId" in action && action.sendId) second.hold(send(action.sendId)); });
    expect(dispatched).toEqual([replayAction(send("a"))]);
    second.release("a");
    expect(dispatched.map((action) => "sendId" in action && action.sendId)).toEqual(["a", "b"]);
    second.release("b");
    expect(second.pending()).toEqual([]);
    await settle();
    expect(await prefs.get("tako.mobile.outbox.k")).toBeNull();
  });

  it.each([
    { releaseBeforeLoad: false, expected: ["a", "b"] },
    { releaseBeforeLoad: true, expected: ["a"] },
  ])("keeps saved sends when a new send arrives during load (released before load: $releaseBeforeLoad)", async ({ releaseBeforeLoad, expected }) => {
    const { prefs, values } = memoryPrefs();
    values.set("tako.mobile.outbox.k", JSON.stringify([{ ...send("a"), tries: 1 }]));
    let finishRead!: () => void;
    const reading = new Promise<void>((resolve) => { finishRead = resolve; });
    const delayedPrefs = { ...prefs, get: async (key: string) => {
      const saved = await prefs.get(key);
      await reading;
      return saved;
    } };

    const outbox = createOutbox(delayedPrefs, "tako.mobile.outbox.k", () => 2_000);
    outbox.hold(send("b"));
    if (releaseBeforeLoad) outbox.release("b");
    finishRead();
    await outbox.ready;
    await settle();

    expect(outbox.pending().map(({ sendId }) => sendId)).toEqual(expected);
    expect(JSON.parse(values.get("tako.mobile.outbox.k") ?? "[]").map((one: OutboxSend) => one.sendId)).toEqual(expected);
    const restarted = createOutbox(prefs, "tako.mobile.outbox.k", () => 3_000);
    await restarted.ready;
    expect(restarted.pending().map(({ sendId }) => sendId)).toEqual(expected);
  });

  it("stops at a send that is lost again and picks up on the next flush", async () => {
    const { prefs } = memoryPrefs();
    const outbox = createOutbox(prefs, "tako.mobile.outbox.k", () => 2_000);
    await outbox.ready;
    outbox.hold(send("a")); outbox.keep("a");
    outbox.hold(send("b")); outbox.keep("b");
    const dispatched: string[] = [];
    const dispatch = (action: Action) => { if ("sendId" in action && action.sendId) { dispatched.push(action.sendId); outbox.hold(send(action.sendId)); } };
    await outbox.flush(dispatch);
    expect(outbox.keep("a")).toBe(true);
    expect(dispatched).toEqual(["a"]);
    await outbox.flush(dispatch);
    expect(dispatched).toEqual(["a", "a"]);
  });

  it("hands a send back after too many tries or a day", async () => {
    const { prefs } = memoryPrefs();
    let now = 2_000;
    const outbox = createOutbox(prefs, "tako.mobile.outbox.k", () => now);
    await outbox.ready;
    outbox.hold(send("a"));
    for (let i = 1; i < OUTBOX_MAX_TRIES; i++) expect(outbox.keep("a")).toBe(true);
    expect(outbox.keep("a")).toBe(false);
    expect(failedComposerSends("bot:bot:thread").map(({ text }) => text)).toEqual(["text a"]);
    outbox.hold(send("b", now));
    now += OUTBOX_MAX_AGE_MS;
    expect(outbox.keep("b")).toBe(false);
    expect(outbox.pending()).toEqual([]);
  });

  const notSentIn = (threadId: string) => failedComposerSends(`bot:bot:${threadId}`).map(({ text }) => text);

  it.each(["in an app left open", "after a restart"])("shows a message too old to send as not sent in its own chat only, %s", async (when) => {
    const { prefs, values } = memoryPrefs();
    const [first, second] = [`first ${when}`, `second ${when}`];
    let now = 2_000;
    let outbox = createOutbox(prefs, "tako.mobile.outbox.k", () => now);
    await outbox.ready;
    outbox.hold({ ...send("a", now), threadId: first }); outbox.keep("a");
    outbox.hold({ ...send("b", now), threadId: second }); outbox.keep("b");
    await vi.waitFor(() => expect(values.get("tako.mobile.outbox.k")).toContain("text b"));
    now += OUTBOX_MAX_AGE_MS;
    if (when === "after a restart") outbox = createOutbox(prefs, "tako.mobile.outbox.k", () => now);
    const banners: Action[] = [];
    await outbox.flush((action) => { if (action.type === "error" || action.type === "notice") banners.push(action); });
    expect(notSentIn(first)).toEqual(["text a"]);
    expect(notSentIn(second)).toEqual(["text b"]);
    expect(banners).toEqual([]);
    await outbox.flush(() => {});
    expect(notSentIn(first)).toEqual(["text a"]);
  });

  it("gives back a picture with the message it was sent with", async () => {
    let now = 2_000;
    const outbox = createOutbox(memoryPrefs().prefs, "tako.mobile.outbox.k", () => now);
    await outbox.ready;
    const text = composeMessage("look", [{ kind: "image", id: "p", path: "/files/cat.png", name: "cat.png", size: 3, mime: "image/png" }]);
    outbox.hold({ ...send("p", now), threadId: "picture", text }); outbox.keep("p");
    now += OUTBOX_MAX_AGE_MS;
    await outbox.flush(() => {});
    expect(failedComposerSends("bot:bot:picture")).toMatchObject([{ text: "look", requestText: text, attachments: [{ kind: "image", path: "/files/cat.png", name: "cat.png" }] }]);
  });

  it("shows the oldest messages as not sent once too many wait, and keeps the rest across a restart", async () => {
    const { prefs } = memoryPrefs();
    const outbox = createOutbox(prefs, "tako.mobile.outbox.k", () => 2_000);
    await outbox.ready;
    const ids = Array.from({ length: OUTBOX_MAX_WAITING + 2 }, (_, index) => `m${index}`);
    for (const id of ids) { outbox.hold({ ...send(id), threadId: "full" }); outbox.keep(id); }
    await vi.waitFor(() => expect(notSentIn("full")).toEqual(["text m0", "text m1"]));
    await vi.waitFor(async () => {
      const restarted = createOutbox(prefs, "tako.mobile.outbox.k", () => 3_000);
      await restarted.ready;
      expect(restarted.pending().map(({ sendId }) => sendId)).toEqual(ids.slice(2));
    });
  });

  it("shows a message as not sent when this device can't save it for later", async () => {
    const outbox = createOutbox({ ...memoryPrefs().prefs, set: async () => { throw new Error("full"); } }, "tako.mobile.outbox.k", () => 2_000);
    await outbox.ready;
    outbox.hold({ ...send("a"), threadId: "unsaved" });
    outbox.keep("a");
    await vi.waitFor(() => expect(notSentIn("unsaved")).toEqual(["text a"]));
    expect(outbox.pending()).toEqual([]);
  });

  it("ignores a saved list it cannot read", async () => {
    const { prefs, values } = memoryPrefs();
    values.set("tako.mobile.outbox.k", "{not json");
    const outbox = createOutbox(prefs, "tako.mobile.outbox.k");
    await outbox.ready;
    expect(outbox.pending()).toEqual([]);
    values.set("tako.mobile.outbox.k", JSON.stringify([{ ownerId: "bot" }]));
    const other = createOutbox(prefs, "tako.mobile.outbox.k");
    await other.ready;
    expect(other.pending()).toEqual([]);
  });

  it("puts a new send behind one already waiting in its chat, and sends them in the order written", async () => {
    const { prefs } = memoryPrefs();
    const outbox = createOutbox(prefs, "tako.mobile.outbox.k", () => 2_000);
    await outbox.ready;
    outbox.hold(send("a")); expect(outbox.keep("a")).toBe(true);
    const dispatched: string[] = [];
    const dispatch = (action: Action) => { if ("sendId" in action && action.sendId) { dispatched.push(action.sendId); outbox.hold(send(action.sendId)); } };
    outbox.hold(send("b"));
    expect(outbox.waitBehind("b")).toBe(true);
    outbox.hold({ ...send("other"), threadId: "elsewhere" });
    expect(outbox.waitBehind("other"), "another chat never waits").toBe(false);
    outbox.release("other");
    await outbox.flush(dispatch);
    expect(dispatched).toEqual(["a"]);
    outbox.release("a");
    expect(dispatched).toEqual(["a", "b"]);
    outbox.release("b");
    expect(outbox.pending()).toEqual([]);
  });

  it("tries again when the network returns, not only on resume, until stopped", () => {
    const network = new EventTarget();
    let resume: (() => void) | null = null;
    const run = vi.fn();
    const stop = onBackOnline({ onResume: (listener) => { resume = listener; return () => { resume = null; }; } }, run, network);
    network.dispatchEvent(new Event("online"));
    resume!();
    expect(run).toHaveBeenCalledTimes(2);
    stop();
    network.dispatchEvent(new Event("online"));
    expect(run).toHaveBeenCalledTimes(2);
    expect(resume).toBeNull();
  });
});

describe("the store with an outbox", () => {
  const SEND = "/api/bots/bot/messages";
  function mount(request: typeof fetch) {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", request);
    vi.stubGlobal("window", new EventTarget());
    let dispatch!: Dispatch<Action>;
    function Capture() { dispatch = useStore().dispatch; return null; }
    renderToStaticMarkup(createElement(StoreProvider, null, createElement(Capture)));
    return dispatch;
  }

  it("keeps a send whose answer never came, without giving the draft back, and releases one the server took", async () => {
    const { prefs } = memoryPrefs();
    const outbox = createOutbox(prefs, "tako.mobile.outbox.k", () => Date.now());
    await outbox.ready;
    const stop = installSendOutbox(outbox);
    let online = false;
    const dispatch = mount(vi.fn<typeof fetch>(async (path) => {
      if (path !== SEND) return new Response("{}");
      if (!online) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ ok: true, threadId: "thread", message: { id: "m1", role: "user", kind: "text", text: "hello", at: 1, sendId: "send-0123456789abcdef" } }), { status: 202 });
    }));
    const onError = vi.fn();
    dispatch({ type: "send", botId: "bot", threadId: "thread", text: "hello", sendId: "send-0123456789abcdef", onError });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(onError).not.toHaveBeenCalled();
    expect(outbox.pending().map((one) => one.sendId)).toEqual(["send-0123456789abcdef"]);
    online = true;
    await outbox.flush(dispatch);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(outbox.pending()).toEqual([]);
    stop();
  });

  it("holds a later send behind one already waiting in the outbox, and delivers both in the order written", async () => {
    const { prefs } = memoryPrefs();
    const outbox = createOutbox(prefs, "tako.mobile.outbox.k", () => Date.now());
    await outbox.ready;
    const stop = installSendOutbox(outbox);
    let online = false;
    const posted: string[] = [];
    const dispatch = mount(vi.fn<typeof fetch>(async (path, init) => {
      if (path !== SEND) return new Response("{}");
      if (!online) throw new TypeError("Failed to fetch");
      const { text, sendId } = JSON.parse(String(init?.body)) as { text: string; sendId: string };
      posted.push(text);
      return new Response(JSON.stringify({ ok: true, threadId: "thread", message: { id: `m-${sendId}`, role: "user", kind: "text", text, at: 1, sendId } }), { status: 202 });
    }));
    const onError = vi.fn();
    dispatch({ type: "send", botId: "bot", threadId: "thread", text: "first", sendId: "send-first-0123456789", onError });
    await vi.advanceTimersByTimeAsync(120_000);
    online = true;
    dispatch({ type: "send", botId: "bot", threadId: "thread", text: "second", sendId: "send-second-012345678", onError });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(posted, "the later send never overtakes the waiting one").toEqual([]);
    await outbox.flush(dispatch);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(posted).toEqual(["first", "second"]);
    expect(onError).not.toHaveBeenCalled();
    stop();
  });

  it("gives the draft back when the server refuses, and forgets the send", async () => {
    const { prefs } = memoryPrefs();
    const outbox = createOutbox(prefs, "tako.mobile.outbox.k");
    await outbox.ready;
    const stop = installSendOutbox(outbox);
    const dispatch = mount(vi.fn<typeof fetch>(async (path) => path === SEND ? new Response(JSON.stringify({ error: "no" }), { status: 409 }) : new Response("{}")));
    const onError = vi.fn();
    dispatch({ type: "send", botId: "bot", threadId: "thread", text: "hello", sendId: "send-0123456789abcdee", onError });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(onError).toHaveBeenCalledOnce();
    expect(outbox.pending()).toEqual([]);
    stop();
  });
});
