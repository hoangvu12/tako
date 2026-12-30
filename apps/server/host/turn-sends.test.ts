import { describe, expect, it, vi } from "vite-plus/test";
import type { ServerResponse } from "node:http";
import type { RuntimeEvent } from "../contracts.ts";
import { SEND_MESSAGE_PATH } from "../drivers/agents-send-message-tool.ts";
import { createTurnSends } from "./turn-sends.ts";

const THREAD = "th";
const at = (fields: Record<string, unknown>) => ({ eventId: "e", provider: "codex", threadId: THREAD, turnId: "t1", createdAt: "2026-12-18T00:00:00.000Z", ...fields }) as unknown as RuntimeEvent;
const started = at({ type: "turn.started" });
const call = (itemId: string, input: Record<string, unknown>, done = false) =>
  at({ type: done ? "item.completed" : "item.started", itemType: "tool", itemId, title: "mcp__agents__send_message", input: JSON.stringify(input), ...(done ? { ok: true } : {}) });

function resumed(sends: ReturnType<typeof createTurnSends>, start: (note: string) => Promise<unknown> = async () => {}): void {
  vi.useFakeTimers();
  sends.resumeOnce(THREAD, { held: () => false, busy: () => false, settled: () => {}, start });
  vi.runAllTimers();
  vi.useRealTimers();
}

function fixture(onPublish?: (sends: ReturnType<typeof createTurnSends>, text: string) => void) {
  const published: string[] = [], interrupted: string[] = [], logged: string[] = [];
  const engine = { background: false };
  const sends = createTurnSends({
    publishUnreported: (_threadId, sent) => { published.push(sent.text); onPublish?.(sends, sent.text); },
    interrupt: (threadId) => interrupted.push(threadId),
    backgroundRunning: () => engine.background,
    log: (line) => logged.push(line),
  });
  return { sends, published, interrupted, logged, engine };
}

describe("a turn whose reply stayed private", () => {
  it("gets one resume when it wrote text after its last tool call and sent nothing to end on, and logs both outcomes", () => {
    const { sends, logged } = fixture();
    sends.mark(started);
    sends.landed(THREAD, { text: "Checking the fares." }, "posted");
    sends.tool(THREAD);
    sends.privateText(THREAD, "Fares are up 4% this week.");
    expect(sends.endedNeedingResume(THREAD, "codex")).toBe(true);

    resumed(sends);
    sends.mark(started);
    sends.privateText(THREAD, "Fares are up 4% this week.");
    expect(sends.endedNeedingResume(THREAD, "codex")).toBe(false);

    resumed(sends);
    sends.mark(started);
    sends.landed(THREAD, { text: "Fares are up 4% this week.", endTurn: true }, "posted");
    expect(sends.endedNeedingResume(THREAD, "codex")).toBe(false);
    expect(logged).toEqual([
      "reply delivery: codex ended with its reply private; resuming once",
      "reply delivery: codex sent nothing after the resume",
      "reply delivery: codex recovered after the resume",
    ]);
  });

  it("gets none when it ended on a send, said nothing, or only worked after it spoke", () => {
    const ended = fixture();
    ended.sends.mark(started);
    ended.sends.privateText(THREAD, "Here is what I found.");
    ended.sends.landed(THREAD, { text: "Fares are up 4%.", endTurn: true }, "posted");
    expect(ended.sends.endedNeedingResume(THREAD, "claude")).toBe(false);

    const quiet = fixture();
    quiet.sends.mark(started);
    quiet.sends.privateText(THREAD, "  ");
    expect(quiet.sends.endedNeedingResume(THREAD, "claude")).toBe(false);

    const toolLast = fixture();
    toolLast.sends.mark(started);
    toolLast.sends.privateText(THREAD, "Saving the file now.");
    toolLast.sends.tool(THREAD);
    expect(toolLast.sends.endedNeedingResume(THREAD, "claude")).toBe(false);
    expect([ended, quiet, toolLast].flatMap((one) => one.logged)).toEqual([]);
  });

  it("gets none when it ended on a message the chat already shows", () => {
    const { sends } = fixture();
    sends.mark(started);
    sends.privateText(THREAD, "Fares are up 4%.");
    sends.landed(THREAD, { text: "Fares are up 4%.", endTurn: true }, "repeated");
    expect(sends.endedNeedingResume(THREAD, "pi")).toBe(false);
  });
});

describe("what a send_message call is told", () => {
  it("says what the chat did with the message", () => {
    const { sends, published } = fixture();
    sends.mark(started);
    sends.landed(THREAD, { text: "On it." }, "posted");
    sends.landed(THREAD, { text: "Done." }, "repeated");
    sends.landed(THREAD, { text: "Late." }, "stopped");
    expect(sends.deliver(THREAD, { text: "On it.", endTurn: false })).toEqual({ text: "Sent." });
    expect(sends.deliver(THREAD, { text: "Done.", endTurn: false })).toEqual({ text: "Not sent again: the chat already shows this message." });
    expect(sends.deliver(THREAD, { text: "Late.", endTurn: false })).toEqual({ text: "Not sent: the person stopped this turn.", isError: true });
    expect(published).toEqual([]);
  });

  it("posts a send the engine's own report did not carry, and says when nothing reached the chat", () => {
    const posting = fixture((sends, text) => sends.landed(THREAD, { text }, "posted"));
    posting.sends.mark(started);
    expect(posting.sends.deliver(THREAD, { text: "Fares are up 4%.", endTurn: true })).toEqual({ text: "Sent." });
    expect(posting.published).toEqual(["Fares are up 4%."]);

    const lost = fixture();
    lost.sends.mark(started);
    expect(lost.sends.deliver(THREAD, { text: "Fares are up 4%.", endTurn: false })).toEqual({ text: "Not sent: nothing reached the chat.", isError: true });
  });
});

describe("a send_message call without text", () => {
  const post = async (sends: ReturnType<typeof createTurnSends>, body: Record<string, unknown>) => {
    const answers: unknown[] = [];
    await sends.route({ method: "POST", path: SEND_MESSAGE_PATH, res: {} as ServerResponse, threadId: THREAD, readBody: async () => body, json: (_res, status, answer) => { answers.push([status, answer]); } });
    return answers;
  };

  it.each([{ end_turn: true }, { text: " ", end_turn: true }])("ends the turn with nothing posted and no resume, on an engine that never reported the call: %j", async (body) => {
    const { sends, published } = fixture();
    sends.mark(started);
    sends.privateText(THREAD, "One report is in, the other is still out.");
    expect(await post(sends, body)).toEqual([[200, { text: "Turn ended, nothing sent." }]]);
    expect(published).toEqual([]);
    expect(sends.endedNeedingResume(THREAD, "codex")).toBe(false);
  });

  it("is refused when the turn goes on", async () => {
    const { sends } = fixture();
    sends.mark(started);
    expect(await post(sends, { end_turn: false })).toEqual([[400, { error: "text must be the message to send." }]]);
  });
});

describe("a send that ends its turn", () => {
  it("stops the engine at its next step and finishes the turn as one that ran to its end", () => {
    const { sends, interrupted } = fixture();
    sends.mark(started);
    sends.mark(call("ack", { text: "On it." }));
    sends.mark(call("ack", { text: "On it." }, true));
    sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "x" }));
    expect(interrupted).toEqual([]);

    sends.mark(call("last", { text: "Fares are up 4%.", end_turn: true }));
    sends.mark(at({ type: "turn.progress", activity: "thinking" }));
    expect(interrupted).toEqual([]);
    sends.mark(call("last", { text: "Fares are up 4%.", end_turn: true }, true));
    sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "Anything" }));
    sends.mark(at({ type: "item.started", itemType: "tool", itemId: "x", title: "Bash" }));
    expect(interrupted).toEqual([THREAD]);

    const error = at({ type: "runtime.error", message: "interrupted" });
    expect(sends.isEndSendStopError(error)).toBe(true);
    expect(sends.mark(at({ type: "turn.completed", ok: false, stopReason: "interrupted" }))).toMatchObject({ type: "turn.completed", ok: true, stopReason: "end_turn" });
  });

  it.each([{ end_turn: true }, { text: " ", end_turn: true }])("stops the engine after a send that only ends the turn, and owes the person nothing: %j", (input) => {
    const { sends, interrupted } = fixture();
    sends.mark(started);
    sends.privateText(THREAD, "One report is in, the other is still out.");
    sends.mark(call("end", input));
    sends.mark(call("end", input, true));
    sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "Anything" }));
    expect(interrupted).toEqual([THREAD]);
    expect(sends.endedNeedingResume(THREAD, "codex")).toBe(false);
  });

  it("stops the engine after a reaction that ends the turn, but lets it go on after one that was refused", () => {
    const reaction = (ok?: boolean) => at({ type: ok === undefined ? "item.started" : "item.completed", itemType: "tool", itemId: "heart", title: "react", input: { emoji: "❤️", end_turn: true }, ok });
    for (const ok of [true, false]) {
      const { sends, interrupted } = fixture();
      sends.mark(started);
      sends.mark(reaction());
      sends.mark(reaction(ok));
      sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "Anything" }));
      expect(interrupted).toEqual(ok ? [THREAD] : []);
    }
  });

  it("lets a call already running in the send's step finish, and stops the engine at its next step", () => {
    const { sends, interrupted } = fixture();
    sends.mark(started);
    sends.mark(call("last", { text: "Booked, details below.", end_turn: true }));
    sends.mark(at({ type: "item.started", itemType: "tool", itemId: "save", title: "attach_file" }));
    sends.mark(call("last", { text: "Booked, details below.", end_turn: true }, true));
    sends.mark(at({ type: "item.completed", itemType: "tool", itemId: "save", title: "attach_file", ok: true }));
    expect(interrupted).toEqual([]);
    sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "Also" }));
    expect(interrupted).toEqual([THREAD]);
  });

  it("keeps the turn open while background work runs, wakes for its result, then stops the engine after the result's send", () => {
    const { sends, interrupted, engine } = fixture();
    sends.mark(started);
    engine.background = true;
    sends.mark(call("wait", { text: "Waiting on the research.", end_turn: true }));
    sends.mark(call("wait", { text: "Waiting on the research.", end_turn: true }, true));
    sends.mark(at({ type: "item.started", itemType: "tool", itemId: "s1", title: "WebFetch", subagentId: "agent-1" }));
    sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "Found it", subagentId: "agent-1" }));
    engine.background = false;
    sends.mark(at({ type: "subagent.completed", subagentId: "agent-1", ok: true }));
    sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "The research is back" }));
    sends.mark(at({ type: "item.started", itemType: "tool", itemId: "r", title: "Read" }));
    expect(interrupted).toEqual([]);

    sends.mark(call("result", { text: "Here is the full picture.", end_turn: true }));
    sends.mark(call("result", { text: "Here is the full picture.", end_turn: true }, true));
    sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "Also" }));
    expect(interrupted).toEqual([THREAD]);
  });

  it("stops the engine after a send that ends the turn when the wake's first step is that send", () => {
    const { sends, interrupted, engine } = fixture();
    sends.mark(started);
    engine.background = true;
    sends.mark(call("wait", { text: "Waiting on the research.", end_turn: true }));
    sends.mark(call("wait", { text: "Waiting on the research.", end_turn: true }, true));
    engine.background = false;
    sends.mark(at({ type: "subagent.completed", subagentId: "agent-1", ok: true }));
    sends.mark(call("result", { text: "Here is the full picture.", end_turn: true }));
    sends.mark(call("result", { text: "Here is the full picture.", end_turn: true }, true));
    expect(interrupted).toEqual([]);
    sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "Also" }));
    expect(interrupted).toEqual([THREAD]);
  });

  it("stops the engine when it talks on while the background work it waits on still runs", () => {
    const { sends, interrupted, engine } = fixture();
    sends.mark(started);
    engine.background = true;
    sends.mark(at({ type: "item.started", itemType: "tool", itemId: "cmd", title: "Bash" }));
    sends.mark(call("wait", { text: "Waiting on the build.", end_turn: true }));
    sends.mark(call("wait", { text: "Waiting on the build.", end_turn: true }, true));
    sends.mark(at({ type: "turn.progress", activity: "command", itemId: "cmd" }));
    expect(interrupted).toEqual([]);
    sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "While we wait" }));
    expect(interrupted).toEqual([THREAD]);
  });

  it("lets the engine wake when one of its subagents ends while another still runs", () => {
    const { sends, interrupted, engine } = fixture();
    sends.mark(started);
    engine.background = true;
    sends.mark(call("wait", { text: "Waiting on both.", end_turn: true }));
    sends.mark(call("wait", { text: "Waiting on both.", end_turn: true }, true));
    sends.mark(at({ type: "subagent.completed", subagentId: "agent-1", ok: false }));
    sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "The first one failed" }));
    expect(interrupted).toEqual([]);
  });

  it("lets the engine wake when one of its background commands ends while other work runs on, and not for any call that ends", () => {
    const { sends, interrupted, engine } = fixture();
    sends.mark(started);
    engine.background = true;
    sends.mark(call("wait", { text: "Waiting on the builds.", end_turn: true }));
    sends.mark(call("wait", { text: "Waiting on the builds.", end_turn: true }, true));
    sends.mark(at({ type: "item.completed", itemType: "tool", itemId: "lookup", ok: true }));
    sends.mark(at({ type: "item.completed", itemType: "tool", itemId: "first", ok: true, backgroundEnded: true }));
    sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "The first build finished" }));
    expect(interrupted).toEqual([]);

    const plain = fixture();
    plain.sends.mark(started);
    plain.engine.background = true;
    plain.sends.mark(call("wait", { text: "Waiting on the builds.", end_turn: true }));
    plain.sends.mark(call("wait", { text: "Waiting on the builds.", end_turn: true }, true));
    plain.sends.mark(at({ type: "item.completed", itemType: "tool", itemId: "lookup", ok: true }));
    plain.sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "Still waiting" }));
    expect(plain.interrupted).toEqual([THREAD]);
  });

  it.each(["during", "after"])("lets the engine answer a message the person writes %s its last send, then stops it after that answer", (when) => {
    const { sends, interrupted } = fixture();
    sends.mark(started);
    if (when === "during") sends.steered(THREAD);
    sends.mark(call("last", { text: "Fares are up 4%.", end_turn: true }));
    sends.mark(call("last", { text: "Fares are up 4%.", end_turn: true }, true));
    if (when === "after") sends.steered(THREAD);
    sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "And the trains" }));
    expect(interrupted).toEqual([]);

    sends.mark(call("trains", { text: "Trains are unchanged.", end_turn: true }));
    sends.mark(call("trains", { text: "Trains are unchanged.", end_turn: true }, true));
    sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "Anything" }));
    expect(interrupted).toEqual([THREAD]);
  });

  it("still stops the engine after its last send when it had read the person's message before", () => {
    const { sends, interrupted } = fixture();
    sends.mark(started);
    sends.steered(THREAD);
    sends.mark(at({ type: "item.started", itemType: "tool", itemId: "x", title: "Bash" }));
    sends.mark(at({ type: "item.completed", itemType: "tool", itemId: "x", ok: true }));
    sends.mark(call("last", { text: "Both are done.", end_turn: true }));
    sends.mark(call("last", { text: "Both are done.", end_turn: true }, true));
    sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "Anything" }));
    expect(interrupted).toEqual([THREAD]);
  });

  it("lets the engine answer a message the person sends while it waits on background work", () => {
    const { sends, interrupted, engine } = fixture();
    sends.mark(started);
    engine.background = true;
    sends.mark(call("wait", { text: "Waiting on the build.", end_turn: true }));
    sends.mark(call("wait", { text: "Waiting on the build.", end_turn: true }, true));
    sends.steered(THREAD);
    sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "Still building" }));
    expect(interrupted).toEqual([]);
  });

  it("stops only the engine's own steps and arms only on its own sends, a subagent's left alone", () => {
    const launched = fixture();
    launched.sends.mark(started);
    launched.sends.mark(call("last", { text: "Done.", end_turn: true }));
    launched.sends.mark(call("last", { text: "Done.", end_turn: true }, true));
    launched.sends.mark(at({ type: "item.started", itemType: "tool", itemId: "s1", title: "Bash", subagentId: "agent-1" }));
    expect(launched.interrupted).toEqual([]);
    launched.sends.mark(at({ type: "item.started", itemType: "tool", itemId: "agent-2", title: "Agent", subagentId: "agent-2" }));
    expect(launched.interrupted).toEqual([THREAD]);

    const child = fixture();
    child.sends.mark(started);
    child.sends.mark(at({ type: "item.started", itemType: "tool", itemId: "cs", title: "mcp__agents__send_message", input: JSON.stringify({ text: "Done.", end_turn: true }), subagentId: "agent-1" }));
    child.sends.mark(at({ type: "item.completed", itemType: "tool", itemId: "cs", ok: true, subagentId: "agent-1" }));
    child.sends.mark(at({ type: "content.delta", streamKind: "assistant_text", delta: "Next" }));
    expect(child.interrupted).toEqual([]);
  });

  it("keeps a stop or a crash during a send's hold as it was, when the stop was not its own", () => {
    const { sends, engine } = fixture();
    sends.mark(started);
    engine.background = true;
    sends.mark(call("wait", { text: "Waiting.", end_turn: true }));
    sends.mark(call("wait", { text: "Waiting.", end_turn: true }, true));
    expect(sends.isEndSendStopError(at({ type: "runtime.error", message: "exited" }))).toBe(false);
    for (const stopReason of ["interrupted", "exit_before_result"]) {
      const ended = at({ type: "turn.completed", ok: false, stopReason });
      expect(sends.mark(ended)).toBe(ended);
    }
  });

  it("leaves an engine's errors alone in a turn no send ended", () => {
    const { sends } = fixture();
    sends.mark(started);
    const failed = at({ type: "turn.completed", ok: false, stopReason: "error" });
    expect(sends.mark(failed)).toBe(failed);
    expect(sends.isEndSendStopError(at({ type: "runtime.error", message: "boom" }))).toBe(false);
  });

  it("asks Claude Code to stop after a send that ends its turn, and only then", () => {
    const { sends } = fixture();
    expect(sends.stopsAfterPostToolUse({ tool_name: "mcp__agents__send_message", tool_input: { text: "Done.", end_turn: true } })).toBe(true);
    expect(sends.stopsAfterPostToolUse({ tool_name: "mcp__agents__send_message", tool_input: { text: "On it." } })).toBe(false);
    expect(sends.stopsAfterPostToolUse({ tool_name: "mcp__agents__send_message", tool_input: { end_turn: true } })).toBe(true);
    expect(sends.stopsAfterPostToolUse({ tool_name: "mcp__agents__send_message", tool_input: { end_turn: false } })).toBe(false);
    expect(sends.stopsAfterPostToolUse({ tool_name: "Bash", tool_input: { text: "Done.", end_turn: true } })).toBe(false);
  });
});

describe("the resume after a reply that stayed private", () => {
  it("tells the engine to send only what it owes and its last send did not say", () => {
    const notes: string[] = [];
    resumed(fixture().sends, async (note) => { notes.push(note); });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("If they are owed it and your last send did not say it, send it now with send_message; otherwise send nothing.");
  });

  it("that could not start leaves the next turn's private reply owed its own resume", async () => {
    vi.useFakeTimers();
    const { sends } = fixture();
    sends.resumeOnce(THREAD, { held: () => false, busy: () => false, settled: () => {}, start: () => Promise.reject(new Error("this thread is already working")) });
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    sends.mark(started);
    sends.privateText(THREAD, "Fares are up 4% this week.");
    expect(sends.endedNeedingResume(THREAD, "codex")).toBe(true);
  });

  it("is owed from the moment it is scheduled until its start settles, and not when the person stopped it", async () => {
    vi.useFakeTimers();
    const { sends } = fixture();
    let started!: () => void;
    sends.resumeOnce(THREAD, { held: () => false, busy: () => false, settled: () => {}, start: () => new Promise<void>((resolve) => { started = resolve; }) });
    expect(sends.owesResume(THREAD)).toBe(true);
    vi.runAllTimers();
    expect(sends.owesResume(THREAD)).toBe(true);
    started();
    await vi.runAllTimersAsync();
    expect(sends.owesResume(THREAD)).toBe(false);

    sends.resumeOnce(THREAD, { held: () => true, busy: () => false, settled: () => {}, start: async () => {} });
    vi.runAllTimers();
    vi.useRealTimers();
    expect(sends.owesResume(THREAD)).toBe(false);
  });
});
