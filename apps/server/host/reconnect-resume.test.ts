import { describe, expect, it } from "vite-plus/test";

import type { RuntimeEvent } from "../contracts.ts";
import { createReconnectResume, RECONNECT_WAIT_MS, reconnectNote, refusedApps, type NeedsReconnect } from "./reconnect-resume.ts";

type Body = RuntimeEvent extends infer E ? E extends RuntimeEvent ? Omit<E, "eventId" | "provider" | "threadId" | "createdAt"> : never : never;
const REFUSAL = "Notion refused its sign-in (it expired or was revoked), so nothing was done. Ask the person to reconnect Notion in Connect apps, then try again; retrying before that won't work.";

function harness(needing: NeedsReconnect[] = [{ server: "notion", label: "Notion" }]) {
  const carried: Array<{ botId: string; threadId: string; note: string }> = [];
  const lines: string[] = [];
  let held = false;
  let starting: Promise<void> | null = null;
  let refuses = false;
  let clock = 1_000;
  const resume = createReconnectResume({
    botOf: (threadId) => (threadId.startsWith("shared") ? null : "bot-1"),
    needing: () => needing,
    held: () => held,
    busy: () => false,
    carryOn: async (botId, threadId, note) => {
      if (refuses) throw new Error("this provider account is being updated: try again shortly");
      if (starting) await starting;
      carried.push({ botId, threadId, note });
    },
    line: (threadId) => lines.push(threadId),
    now: () => clock,
    later: (run) => run(),
  });
  const send = (body: Body, threadId = "t1") => resume.onEvent({ eventId: "e", provider: "fake", threadId, createdAt: "", ...body } as RuntimeEvent);
  const turn = (opts: { output?: string; text: string; threadId?: string; stopReason?: "cancelled" }) => {
    send({ type: "turn.started" }, opts.threadId);
    if (opts.output !== undefined) {
      send({ type: "item.started", itemType: "tool", title: "mcp__notion__notion-create-pages" }, opts.threadId);
      send({ type: "item.completed", itemType: "tool", ok: false, output: opts.output }, opts.threadId);
    }
    send({ type: "item.completed", itemType: "assistant_text", text: opts.text }, opts.threadId);
    send({ type: "turn.completed", ok: true, ...(opts.stopReason ? { stopReason: opts.stopReason } : {}) } as Body, opts.threadId);
  };
  return { resume, carried, lines, turn, send, hold: (on: boolean) => { held = on; }, refuse: (on: boolean) => { refuses = on; }, startsWhen: (start: Promise<void>) => { starting = start; }, tick: (ms: number) => { clock += ms; } };
}

describe("reconnect resume", () => {
  it("reads the apps a refusal asks to reconnect", () => {
    expect(refusedApps(REFUSAL)).toEqual(["notion"]);
    expect(refusedApps("HTTP 401\n\nLinear refused the sign-in: it expired or was revoked. Ask the person to reconnect Linear in Connect apps.")).toEqual(["linear"]);
    expect(refusedApps("Page created.")).toEqual([]);
  });

  it("carries the task on once the refused app is reconnected, once, with a quiet line", async () => {
    const h = harness();
    h.turn({ output: REFUSAL, text: "Notion needs reconnecting in Connect apps; I'll finish once it is." });
    expect(h.resume.waiting()).toEqual(["t1"]);
    h.resume.reconnected("linear");
    expect(h.carried).toEqual([]);
    h.resume.reconnected("notion");
    expect(h.carried).toEqual([{ botId: "bot-1", threadId: "t1", note: reconnectNote("Notion") }]);
    await expect.poll(() => h.lines).toEqual(["t1"]);
    h.resume.reconnected("notion");
    expect(h.carried).toHaveLength(1);
  });

  it("waits on an app the last words name when its sign-in is one to redo, even with no call refused", () => {
    const h = harness();
    h.turn({ text: "I drafted the checklist. Notion needs reconnecting in Connect apps, then I'll add it there." });
    h.resume.reconnected("notion");
    expect(h.carried).toHaveLength(1);
  });

  it("names only the app that was reconnected, and carries on again once the other one is", () => {
    const h = harness([{ server: "notion", label: "Notion" }, { server: "linear", label: "Linear" }]);
    h.turn({ text: "Notion and Linear need reconnecting in Connect apps." });
    h.resume.reconnected("notion");
    expect(h.carried.map(({ note }) => note)).toEqual([reconnectNote("Notion")]);
    h.send({ type: "turn.started" });
    h.resume.reconnected("linear");
    expect(h.carried.map(({ note }) => note)).toEqual([reconnectNote("Notion"), reconnectNote("Linear")]);
  });

  it("shows no line for a carry-on that could not start, and keeps the wait for the next reconnect", async () => {
    const h = harness();
    h.turn({ output: REFUSAL, text: "Notion needs reconnecting." });
    h.refuse(true);
    h.resume.reconnected("notion");
    await expect.poll(() => h.resume.waiting()).toEqual(["t1"]);
    expect(h.lines).toEqual([]);
    h.refuse(false);
    h.resume.reconnected("notion");
    await expect.poll(() => h.lines).toEqual(["t1"]);
  });

  it("leaves a turn alone that never hit the app, or whose app is fine now", () => {
    const fine = harness([]);
    fine.turn({ output: REFUSAL, text: "Done." });
    expect(fine.resume.waiting()).toEqual([]);
    const h = harness();
    h.turn({ text: "Here is your summary." });
    expect(h.resume.waiting()).toEqual([]);
  });

  it("does nothing in a chat of no bot's, after a cancel, once the person wrote again, or a day later", () => {
    const shared = harness();
    shared.turn({ output: REFUSAL, text: "Notion needs reconnecting.", threadId: "shared-1" });
    expect(shared.resume.waiting()).toEqual([]);
    const cancelled = harness();
    cancelled.turn({ output: REFUSAL, text: "", stopReason: "cancelled" });
    expect(cancelled.resume.waiting()).toEqual([]);
    const moved = harness();
    moved.turn({ output: REFUSAL, text: "Notion needs reconnecting." });
    moved.turn({ text: "Sure, here is the weather." });
    moved.resume.reconnected("notion");
    expect(moved.carried).toEqual([]);
    const late = harness();
    late.turn({ output: REFUSAL, text: "Notion needs reconnecting." });
    late.tick(RECONNECT_WAIT_MS + 1);
    late.resume.reconnected("notion");
    expect(late.carried).toEqual([]);
  });

  it("does not start over a busy chat, and carries on once that chat is free", () => {
    const h = harness([{ server: "notion", label: "Notion" }, { server: "linear", label: "Linear" }]);
    h.turn({ text: "Notion and Linear need reconnecting in Connect apps." });
    h.resume.reconnected("notion");
    h.send({ type: "turn.started" });
    h.hold(true);
    h.resume.reconnected("linear");
    expect(h.carried.map(({ note }) => note)).toEqual([reconnectNote("Notion")]);
    h.hold(false);
    h.send({ type: "turn.completed", ok: true } as Body);
    expect(h.carried.map(({ note }) => note)).toEqual([reconnectNote("Notion"), reconnectNote("Linear")]);
  });

  it("does not bring back a wait the person wrote past while its carry-on failed to start", async () => {
    const h = harness();
    let fail = (_error: Error) => {};
    h.startsWhen(new Promise((_resolve, reject) => { fail = reject; }));
    h.turn({ output: REFUSAL, text: "Notion needs reconnecting." });
    h.resume.reconnected("notion");
    h.send({ type: "turn.started" });
    h.turn({ text: "Sure, here is the weather." });
    fail(new Error("the chat went on"));
    await new Promise((resolve) => setImmediate(resolve));
    expect(h.resume.waiting()).toEqual([]);
    expect(h.lines).toEqual([]);
  });
});
