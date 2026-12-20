import { describe, expect, it, vi } from "vite-plus/test";

import type { RuntimeEvent, SideExchange, SteerOutcome } from "../contracts.ts";
import type { Checklist } from "../batch-checklist.ts";
import { toolStep } from "../step-summary.ts";
import { addHeldSecretScrubber, HELD_SECRET_MASK } from "../../../packages/shared/redact.ts";
import { sideReplyText } from "../side-reply-prompt.ts";
import type { SideRunning } from "../side-reply-prompt.ts";
import { createSideReplies, repliesWhileWorking, runningAsk, type SideRequest, type SideSendFacts, type SideWriter } from "./side-replies.ts";
import type { TranscriptRow } from "./side-transcript.ts";

const THREAD = "th1";
const TURN = "turn-1";
const BOT = "bot1";

function event(fields: Record<string, unknown>): RuntimeEvent {
  return { eventId: `e${Math.random()}`, provider: "claudeAgent", threadId: THREAD, turnId: TURN, createdAt: new Date().toISOString(), ...fields } as RuntimeEvent;
}
const toolStart = (title: string, input: unknown, id = title) =>
  event({ type: "item.started", itemType: "tool", itemId: id, title, input: JSON.stringify(input), step: toolStep({ title, input: JSON.stringify(input) }) });

const said = (text: string) => event({ type: "item.completed", itemType: "assistant_text", itemId: `t${Math.random()}`, text });

function setup(options: { reply?: string | ((options: Parameters<SideWriter>[1]) => Promise<string>); steers?: boolean; steerOutcome?: SteerOutcome; writer?: boolean; checklist?: Checklist | null; threads?: SideRunning[]; timeoutMs?: number; pauses?: boolean; fresh?: boolean; now?: () => number; folder?: string; fileLookMs?: number; engine?: (question: string, history: readonly SideExchange[]) => Promise<string>; engineMs?: number; saved?: Record<string, string> } = {}) {
  const turn = { running: true, steered: [] as string[], queued: [] as string[], paused: [] as string[] };
  const posts: string[] = [];
  const prompts: string[] = [];
  const logs: string[] = [];
  const rows: TranscriptRow[] = [
    { id: "m1", role: "user", kind: "text", text: "find me the three cheapest flights to Goa next week" },
    { id: "m2", role: "bot", kind: "text", text: "On it, comparing fares now." },
  ];
  const writer: SideWriter = vi.fn(async (prompt: string, writing: Parameters<SideWriter>[1]) => {
    prompts.push(prompt);
    const reply = options.reply ?? "Yes, I'm doing this myself. I'm comparing fares right now.";
    return typeof reply === "string" ? reply : reply(writing);
  });
  const replies = createSideReplies<SideRequest>({
    writer: () => (options.writer === false ? null : { write: writer, ...(options.folder ? { folder: options.folder } : {}) }),
    bot: () => ({ name: "Pepper", soul: "A travel helper." }),
    transcript: () => rows,
    savedResults: () => ({ bytes: (file) => options.saved?.[file]?.length ?? null, redactedText: (file) => options.saved?.[file] ?? null }),
    runningTurnQuestion: () => (options.engine ? (question, history) => options.engine!(question, history) : null),
    checklist: () => options.checklist ?? null,
    threads: () => options.threads ?? [],
    busy: () => turn.running,
    canSteer: () => turn.running && options.steers !== false,
    steer: async (_request, prompt) => {
      const outcome = options.steerOutcome ?? "steered";
      if (outcome !== "refused") turn.steered.push(prompt);
      return outcome;
    },
    queueNext: (_request, prompt) => { turn.queued.push(prompt); },
    post: (_threadId, text) => { posts.push(text); },
    ...(options.pauses ? { pause: async (_request: SideRequest, prompt: string) => { turn.paused.push(prompt); turn.running = false; } } : {}),
    timeoutMs: options.timeoutMs,
    engineMs: options.engineMs,
    fileLookMs: options.fileLookMs,
    log: (line) => { logs.push(line); },
    ...(options.now ? { now: options.now } : {}),
  });
  // a turn that has already said something, unless the test is about one that just started
  if (!options.fresh) {
    replies.onEvent(event({ type: "turn.started" }));
    replies.onEvent(said("On it, comparing fares now."));
  }
  let n = 0;
  const send = (text: string) => {
    const id = `p${++n}`;
    rows.push({ id, role: "user", kind: "text", text, steered: true });
    return replies.handle({ botId: BOT, threadId: THREAD, messageId: id, text, prompt: `Person: ${text}` });
  };
  return { replies, turn, posts, prompts, send, writer, rows, logs };
}

describe("the side responder's prompt and reply", () => {
  it("posts the model's words as they are, and nothing empty, fenced or overlong", () => {
    expect(sideReplyText("  Yes, myself.\n")).toBe("Yes, myself.");
    expect(sideReplyText("   ")).toBeNull();
    expect(sideReplyText("```\nYes\n```")).toBeNull();
    expect(sideReplyText("x".repeat(2_000))).toBeNull();
  });

  it("gives the responder the task, where it stands, the conversation and the new message", async () => {
    const { replies, prompts, send } = setup({ checklist: { title: "Fares", verb: "check", items: [{ text: "IndiGo", state: "done" }, { text: "Air India", state: "open" }, { text: "Vistara", state: "open" }] } });
    replies.onEvent(event({ type: "turn.started" }));
    replies.onEvent(toolStart("WebSearch", { query: "Delhi to Goa flights next week" }));
    replies.onEvent(event({ type: "turn.progress", activity: "tool", tool: "set_status", label: "Comparing Goa fares" }));
    await send("are you doing this yourself?");
    const prompt = prompts[0]!;
    expect(prompt).toContain("find me the three cheapest flights to Goa next week");
    expect(prompt).toContain("- Doing now: Comparing Goa fares");
    expect(prompt).toContain('Checklist "Fares": 1 of 3 done, next: Air India.');
    expect(prompt).toContain("Pepper: On it, comparing fares now.");
    expect(prompt).toContain("<<<\nare you doing this yourself?\n>>>");
    expect(prompt).toContain("the person's message reaches it at its next step");
    expect(prompt).not.toContain("Person: are you doing this yourself?");
  });

  it("shows each step still running and for how long, and the work running alongside it", async () => {
    let clock = 0;
    const { replies, prompts, send } = setup({ now: () => clock, threads: [{ label: "Hotels in Panjim", ms: 4 * 60_000 }] });
    replies.onEvent(toolStart("Bash", { command: "pnpm test" }, "tests"));
    replies.onEvent(event({ type: "subagent.started", subagentId: "sub-1", title: "Research prices" }));
    replies.onEvent({ ...toolStart("Bash", { command: "curl -s https://example.test/prices" }, "sub-fetch"), subagentId: "sub-1" } as RuntimeEvent);
    clock = 47_000;
    await send("how's it going?");
    expect(prompts[0]).toMatch(/\n- Running: [^\n]+, for 47 s\n/);
    expect(prompts[0]!.match(/\n- Running: /g)).toHaveLength(1);
    expect(prompts[0]).toContain("\n- Also running alongside: Research prices, for 47 s\n");
    expect(prompts[0]).toContain("\n- Also running alongside: Hotels in Panjim, for 4 min\n");

    replies.onEvent(event({ type: "item.completed", itemType: "tool", itemId: "tests", ok: true }));
    replies.onEvent(event({ type: "subagent.completed", subagentId: "sub-1", ok: true }));
    await send("and now?");
    expect(prompts[1]).not.toContain("- Running: ");
    expect(prompts[1]).not.toContain("Research prices");
  });

  it("reports the running turn's newest step and when it began, and nothing once the turn ends", () => {
    let clock = 1_000;
    const { replies } = setup({ now: () => clock });
    replies.onEvent(toolStart("WebSearch", { query: "Delhi to Goa flights next week" }, "tool-1"));
    expect(replies.latestStep(THREAD)).toEqual({ step: expect.stringContaining("Goa flights"), at: 1_000 });
    clock = 5_000;
    replies.onEvent(toolStart("WebSearch", { query: "Mumbai to Goa trains" }, "tool-2"));
    expect(replies.latestStep(THREAD)).toEqual({ step: expect.stringContaining("Goa trains"), at: 5_000 });
    replies.onEvent(event({ type: "turn.completed" }));
    expect(replies.latestStep(THREAD)).toBeUndefined();
  });

  it("tells the responder how long ago the work was last heard from", async () => {
    let clock = 0;
    const { replies, prompts, send } = setup({ now: () => clock });
    replies.onEvent(toolStart("WebSearch", { query: "Delhi to Goa flights next week" }, "tool-1"));
    clock += 20 * 60_000;
    await send("are you stuck?");
    replies.onEvent(event({ type: "item.completed", itemType: "tool", itemId: "tool-1", ok: true }));
    await send("and now?");
    expect(prompts[0]).toContain("- Last heard from the work: 20 min ago\n");
    expect(prompts[1]).toContain("- Last heard from the work: just now\n");
  });

  it("tells the responder the message waits for the task to end when the engine cannot take it now", async () => {
    const { prompts, send } = setup({ steers: false });
    await send("only direct flights");
    expect(prompts[0]).toContain("the person's message reaches it once the task in progress is done");
    expect(prompts[0]).not.toContain("at its next step");
  });

  it("reads the running ask: the person's last message that started a turn", () => {
    const rows: TranscriptRow[] = [
      { id: "a", role: "user", kind: "text", text: "first ask" },
      { id: "b", role: "bot", kind: "activity" },
      { id: "c", role: "user", kind: "text", text: "earlier aside", steered: true },
      { id: "d", role: "user", kind: "text", text: "new", steered: true },
    ];
    expect(runningAsk(rows, "d")).toBe("first ask");
  });
});

describe("what the quick reply knows", () => {
  it("gives the helper the whole conversation with every step's result, the saved whole result over its preview", async () => {
    const { rows, prompts, send } = setup({ saved: { "out-1.txt": "Linh: the call is at 8:00 AM Paris time on Friday, and the whole thread goes on" } });
    rows.push(
      { id: "a1", role: "bot", kind: "activity", tool: { name: "whatsapp.read", itemId: "t1", ok: true, input: '{"chat":"Linh"}', output: "Linh: the call is at 8:00 AM", savedOutput: { file: "out-1.txt" } } },
      { id: "a2", role: "bot", kind: "activity", tool: { name: "WebSearch", itemId: "t2", ok: false, input: '{"query":"Goa fares"}', output: "rate limited" } },
    );
    await send("what is 8am there in Vietnam time?");
    expect(prompts[0]).toContain('[step: whatsapp.read] {"chat":"Linh"}\n→ Linh: the call is at 8:00 AM Paris time on Friday, and the whole thread goes on');
    expect(prompts[0]).toContain("[step: WebSearch]");
    expect(prompts[0]).toContain("→ failed: rate limited");
    expect(prompts[0]).toContain("Person: find me the three cheapest flights to Goa next week");
    expect(prompts[0]!.indexOf("[step: whatsapp.read]")).toBeLessThan(prompts[0]!.indexOf("<<<\nwhat is 8am there in Vietnam time?\n>>>"));
  });

  it("asks the working engine first: its answer is the reply, the helper is never called, and the next question carries the earlier exchange", async () => {
    const asked: Array<{ question: string; history: readonly SideExchange[] }> = [];
    const { turn, posts, send, writer } = setup({ engine: async (question, history) => { asked.push({ question, history }); return asked.length === 1 ? "8 AM in Paris is 1 PM in Vietnam." : "Yes, Friday."; } });
    expect(await send("what is 8am there in Vietnam time?")).toBe("steered");
    expect(await send("and that's Friday?")).toBe("steered");
    expect(posts).toEqual(["8 AM in Paris is 1 PM in Vietnam.", "Yes, Friday."]);
    expect(writer).not.toHaveBeenCalled();
    expect(asked[0]!.question).toMatch(/what is 8am there in Vietnam time\?$/);
    expect(asked[0]!.history).toEqual([]);
    expect(asked[1]!.history).toEqual([{ question: "what is 8am there in Vietnam time?", response: "8 AM in Paris is 1 PM in Vietnam." }]);
    expect(turn.steered[0]).toContain('not an instruction: "8 AM in Paris is 1 PM in Vietnam."');
  });

  it("tells the helper its earlier asides of this turn, and leaves the quick-reply rows out of the conversation", async () => {
    const { rows, prompts, send } = setup({ reply: "Still comparing fares." });
    await send("how's it going?");
    rows.push({ id: "q1", role: "bot", kind: "text", text: "Still comparing fares.", sideReply: true });
    await send("any cheap ones yet?");
    expect(prompts[1]).toContain("- They asked: how's it going?\n  You replied: Still comparing fares.");
    expect(prompts[1]).not.toContain("Pepper: Still comparing fares.");
  });

  it("joins a second request for the same message to the one in flight", async () => {
    const { replies, posts, writer } = setup({ reply: async () => { await new Promise((resolve) => setTimeout(resolve, 20)); return "Sure."; } });
    const request = { botId: BOT, threadId: THREAD, messageId: "same", text: "and hotels?", prompt: "Person: and hotels?" };
    const [first, second] = await Promise.all([replies.handle(request), replies.handle(request)]);
    expect([first, second]).toEqual(["steered", "steered"]);
    expect(posts).toEqual(["Sure."]);
    expect(writer).toHaveBeenCalledTimes(1);
  });

  it("answers a message once: a later retry of the same message posts and passes on nothing more", async () => {
    const { replies, posts, turn, writer } = setup({ reply: "Sure." });
    const request = { botId: BOT, threadId: THREAD, messageId: "again", text: "and hotels?", prompt: "Person: and hotels?" };
    expect(await replies.handle(request)).toBe("steered");
    expect(await replies.handle(request)).toBe("steered");
    expect(posts).toEqual(["Sure."]);
    expect(turn.steered).toHaveLength(1);
    expect(writer).toHaveBeenCalledTimes(1);
  });

  it("cancels an open aside when a new turn replaces the running one, and posts nothing into it", async () => {
    const { replies, posts, send, writer } = setup({ reply: () => new Promise(() => {}) });
    const sent = send("only direct flights");
    await vi.waitFor(() => expect(writer).toHaveBeenCalled());
    replies.onEvent(event({ type: "turn.started", turnId: "turn-2" }));
    expect(await sent).toBe("fallback");
    expect(posts).toEqual([]);
  });

  it("cancels nothing on a late completion of an earlier turn", async () => {
    const { replies, posts, send } = setup({ reply: async () => { await new Promise((resolve) => setTimeout(resolve, 20)); return "Sure."; } });
    const sent = send("and hotels?");
    replies.onEvent(event({ type: "turn.completed", turnId: "turn-0", ok: true }));
    expect(await sent).toBe("steered");
    expect(posts).toEqual(["Sure."]);
  });

  it("reads the conversation only up to the message it answers, never the ones queued after it", async () => {
    const { replies, rows, prompts } = setup();
    rows.push({ id: "now", role: "user", kind: "text", text: "how's it going?", steered: true }, { id: "later", role: "user", kind: "text", text: "also book the hotel at Baga", steered: true });
    await replies.handle({ botId: BOT, threadId: THREAD, messageId: "now", text: "how's it going?", prompt: "Person: how's it going?" });
    expect(prompts[0]).toContain("<<<\nhow's it going?\n>>>");
    expect(prompts[0]).not.toContain("book the hotel at Baga");
  });

  it("hides secrets everywhere in the prompt, the task and the new message too", async () => {
    const { rows, prompts, send } = setup();
    rows[0] = { ...rows[0]!, text: "book it with my key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH" };
    await send("did sk-ant-api03-zyxwvutsrqponmlkjihgfedcba9876543210ABCDEFGH work?");
    expect(prompts[0]).not.toContain("abcdefghijklmnopqrstuvwxyz0123456789");
    expect(prompts[0]).not.toContain("zyxwvutsrqponmlkjihgfedcba9876543210");
  });

  it("never brings back what was said before a /clear as the task, in a quick reply or a burst", async () => {
    const cleared = (rows: TranscriptRow[]) => rows.push(
      { id: "c", role: "bot", kind: "compaction", compaction: { summary: "", firstKeptId: "", foldedThroughId: "m2", tokensBefore: 0, by: "person", cleared: true } },
      { id: "a1", role: "bot", kind: "activity", tool: { name: "Read", itemId: "t1", ok: true, input: "{}", output: "notes" } },
    );
    const aside = setup();
    cleared(aside.rows);
    await aside.send("how's it going?");
    expect(aside.prompts[0]).toContain("[step: Read]");
    expect(aside.prompts[0]).not.toContain("three cheapest flights");

    const burst = setup({ fresh: true });
    cleared(burst.rows);
    burst.replies.onEvent(event({ type: "turn.started" }));
    await burst.send("and hotels");
    expect(burst.turn.steered[0]).toContain("Person: and hotels");
    expect(burst.turn.steered[0]).not.toContain("three cheapest flights");
  });

  it("hides a held secret that a clipped field would cut, and one spaced the way the store keeps it", async () => {
    const remove = addHeldSecretScrubber((text) => text.replaceAll("HELDCANARY-7731-XYZ", HELD_SECRET_MASK).replaceAll("fake  held  pw", HELD_SECRET_MASK));
    try {
      const { rows, prompts, send } = setup();
      rows[0] = { ...rows[0]!, text: "log in with fake  held  pw please" };
      await send(`${"x".repeat(1_490)} HELDCANARY-7731-XYZ`);
      expect(prompts[0]).not.toContain("HELDCANA");
      expect(prompts[0]).not.toContain("fake held pw");
    } finally {
      remove();
    }
  });

  it("writes the reply without the folder only on a call that has no tools", async () => {
    const { send, writer } = setup();
    await send("how's it going?");
    expect(vi.mocked(writer).mock.calls[0]![1]).toMatchObject({ toolFree: true });
  });

  it("logs why an engine failed without the secrets its error quoted", async () => {
    const { logs, send } = setup({ engine: () => Promise.reject(new Error("bad config: sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH")), reply: "Sure." });
    await send("and hotels?");
    expect(logs.find((line) => line.startsWith("side reply: failed by the running engine"))).toBeDefined();
    expect(logs.join("\n")).not.toContain("abcdefghijklmnopqrstuvwxyz0123456789");
  });

  it("keeps the whole prompt within 100k tokens at three characters each, however long a result is", async () => {
    const { rows, prompts, send } = setup();
    rows.push({ id: "a1", role: "bot", kind: "activity", tool: { name: "Read", itemId: "t1", ok: true, input: "{}", output: "7".repeat(400_000) } });
    await send("how's it going?");
    expect(prompts).toHaveLength(1);
    expect(prompts[0]!.length).toBeLessThanOrEqual(300_000);
    expect(prompts[0]).toContain("<<<\nhow's it going?\n>>>");
  });

  it("cancels an open aside when the turn ends, posts nothing and leaves the message for the next turn", async () => {
    const { replies, turn, posts, send, writer } = setup({ reply: () => new Promise(() => {}) });
    const sent = send("only direct flights");
    await vi.waitFor(() => expect(writer).toHaveBeenCalled());
    turn.running = false;
    replies.onEvent(event({ type: "turn.completed", ok: true }));
    expect(await sent).toBe("fallback");
    expect(posts).toEqual([]);
    expect(turn.queued).toEqual(["Person: only direct flights"]);
  });

  it("writes the reply from the conversation when the engine refuses, runs over its time or answers nothing usable", async () => {
    for (const engine of [() => Promise.reject(new Error("Side questions are not supported in this context")), () => new Promise<string>(() => {}), async () => "   "]) {
      const { posts, send, writer } = setup({ engine, engineMs: 20, reply: "It's 1 PM in Vietnam." });
      expect(await send("what is 8am there in Vietnam time?")).toBe("steered");
      expect(writer).toHaveBeenCalledTimes(1);
      expect(posts).toEqual(["It's 1 PM in Vietnam."]);
    }
  });
});

describe("side reply routing", () => {
  it("posts the reply, then passes the message into the running turn with the reply marked as already said", async () => {
    const { turn, posts, send } = setup({ reply: "Sure, right after the fares." });
    expect(await send("also find me a hotel in Panjim")).toBe("steered");
    expect(posts).toEqual(["Sure, right after the fares."]);
    expect(turn).toMatchObject({ running: true, queued: [], paused: [] });
    expect(turn.steered).toHaveLength(1);
    expect(turn.steered[0]).toContain("Person: also find me a hotel in Panjim");
    expect(turn.steered[0]).toContain('not an instruction: "Sure, right after the fares."');
    expect(turn.steered[0]).toContain("never acknowledge, repeat or answer it again");
    expect(turn.steered[0]).toContain("say only what is new");
  });

  it("passes a question in too, so the turn knows what was asked even when it needs nothing", async () => {
    const { turn, posts, send } = setup();
    expect(await send("are you doing this yourself?")).toBe("steered");
    expect(posts).toEqual(["Yes, I'm doing this myself. I'm comparing fares right now."]);
    expect(turn.steered[0]).toContain("Person: are you doing this yourself?");
    expect(turn.steered[0]).toContain("Act only on the person's own words above.");
    expect(turn.running).toBe(true);
  });

  it("queues the message first for the next turn when the engine cannot take it mid-turn, and never pauses the turn", async () => {
    const { turn, posts, send } = setup({ steers: false, pauses: true, reply: "Got it, direct flights only, once this search is done." });
    expect(await send("only direct flights please")).toBe("queued");
    expect(turn).toMatchObject({ running: true, steered: [], paused: [] });
    expect(turn.queued).toHaveLength(1);
    expect(turn.queued[0]).toContain("Person: only direct flights please");
    expect(turn.queued[0]).toContain('not an instruction: "Got it, direct flights only, once this search is done."');
    expect(turn.queued[0]).toContain("When their words need nothing more, send nothing.");
    expect(posts).toEqual(["Got it, direct flights only, once this search is done."]);
  });

  it("queues a message the ending turn refused", async () => {
    const { turn, send } = setup({ steerOutcome: "refused", reply: "Got it." });
    expect(await send("only direct flights")).toBe("queued");
    expect(turn.queued).toHaveLength(1);
  });

  it("drops a reply that is ready only after the turn ended, and queues the message for the next turn to answer", async () => {
    let finish!: (value: string) => void;
    const { turn, send, posts } = setup({ reply: () => new Promise((resolve) => { finish = resolve; }) });
    const pending = send("only direct flights");
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    turn.running = false;
    finish("Got it.");
    expect(await pending).toBe("dropped");
    expect(posts).toEqual([]);
    expect(turn.steered).toEqual([]);
    expect(turn.queued).toEqual(["Person: only direct flights"]);
  });

  it("never stops the turn itself: a message asking to drop the work only gets a reply and reaches the turn", async () => {
    const { turn, posts, send } = setup({ reply: "Okay, I'll leave it there." });
    expect(await send("actually forget it, don't bother")).toBe("steered");
    expect(turn.running).toBe(true);
    expect(turn.steered[0]).toContain("Person: actually forget it, don't bother");
    expect(posts).toEqual(["Okay, I'll leave it there."]);
  });

  it("folds a burst into the turn it just started: no quick reply and no responder call, one answer for both", async () => {
    const { turn, posts, send, writer } = setup({ fresh: true });
    expect(await send("find me cheap flights to Goa")).toBe("folded");
    expect(writer).not.toHaveBeenCalled();
    expect(posts).toEqual([]);
    expect(turn.steered).toHaveLength(1);
    expect(turn.steered[0]).toContain("Person: find me cheap flights to Goa");
    expect(turn.steered[0]).toContain("right after their message before it, \"find me the three cheapest flights to Goa next week\"");
    expect(turn.steered[0]).toContain("answer them together, once");
  });

  it("folds a burst sent before the engine has started the turn into that turn once it starts, not into a second turn", async () => {
    const options: { fresh: boolean; steerOutcome: SteerOutcome } = { fresh: true, steerOutcome: "refused" };
    const { replies, turn, send } = setup(options);
    const sent = send("find me cheap flights to Goa");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(turn.steered).toEqual([]);
    options.steerOutcome = "steered";
    replies.onEvent(event({ type: "turn.started" }));
    expect(await sent).toBe("folded");
    expect(turn.steered).toHaveLength(1);
    expect(turn.steered[0]).toContain("answer them together, once");
    expect(turn.queued).toEqual([]);
  });

  it("folds a burst on an engine that cannot steer by pausing the silent turn and running both together", async () => {
    const { turn, posts, send } = setup({ fresh: true, steers: false, pauses: true });
    expect(await send("find me cheap flights to Goa")).toBe("folded");
    expect(posts).toEqual([]);
    expect(turn.paused).toHaveLength(1);
    expect(turn.paused[0]).toContain("answer them together, once");
  });

  it("does not fold into a turn that has worked a while, even a silent one", async () => {
    let at = 1_000_000;
    const { replies, send, writer } = setup({ fresh: true, now: () => at });
    replies.onEvent(event({ type: "turn.started" }));
    at += 31_000;
    expect(await send("are you doing this yourself?")).toBe("steered");
    expect(writer).toHaveBeenCalledTimes(1);
  });

  it("does not fold into a turn that has started a step", async () => {
    const { replies, send } = setup({ fresh: true });
    replies.onEvent(event({ type: "turn.started" }));
    replies.onEvent(toolStart("WebSearch", { query: "Goa flights" }));
    expect(await send("are you doing this yourself?")).toBe("steered");
  });

  it("steers the message in with a note to keep the earlier ask going when the responder fails, times out or writes nothing usable", async () => {
    const failing = setup({ reply: () => Promise.reject(new Error("boom")) });
    expect(await failing.send("who are their two closest competitors?")).toBe("fallback");
    expect(failing.turn.steered).toHaveLength(1);
    expect(failing.turn.steered[0]).toContain("Person: who are their two closest competitors?");
    expect(failing.turn.steered[0]).toContain("Keep the earlier task going unless they say to stop or drop it");
    expect(failing.turn.queued).toEqual([]);
    expect(failing.posts).toEqual([]);

    const slow = setup({ reply: () => new Promise(() => {}), timeoutMs: 20 });
    expect(await slow.send("hi?")).toBe("fallback");
    expect(slow.turn.steered[0]).toContain("Keep the earlier task going");
    expect(slow.posts).toEqual([]);

    const unusable = setup({ reply: "   " });
    expect(await unusable.send("hi?")).toBe("fallback");
    expect(unusable.turn).toMatchObject({ running: true, queued: [] });
    expect(unusable.turn.steered[0]).toContain("Keep the earlier task going");
  });

  it("lets the responder read the working folder where its engine can, and never elsewhere", async () => {
    const reads = setup({ folder: "/work/site", reply: async (writing) => (writing.readFiles ? "No, the nav stays the same." : "I'll check.") });
    expect(await reads.send("does this change the nav?")).toBe("steered");
    expect(reads.writer).toHaveBeenCalledTimes(1);
    expect(reads.writer).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ readFiles: { folder: "/work/site", rounds: 3 } }));
    expect(reads.prompts[0]).toContain("You may read and search files in the working folder");
    expect(reads.posts).toEqual(["No, the nav stays the same."]);

    const cannot = setup({ reply: async (writing) => (writing.readFiles ? "No, the nav stays the same." : "I'll check.") });
    await cannot.send("does this change the nav?");
    expect(cannot.writer).toHaveBeenCalledWith(expect.any(String), expect.not.objectContaining({ readFiles: expect.anything() }));
    expect(cannot.prompts[0]).not.toContain("working folder");
    expect(cannot.posts).toEqual(["I'll check."]);
  });

  it("writes the reply without the folder when a look in it runs over its time or rounds", async () => {
    const answer = async (writing: Parameters<SideWriter>[1], look: () => Promise<string>) => {
      if (writing.readFiles) return look();
      await new Promise((resolve) => setTimeout(resolve, 50));
      return "Not sure yet, I'll check after the tests.";
    };
    const slow = setup({ folder: "/work/site", timeoutMs: 300, fileLookMs: 20, reply: (writing) => answer(writing, () => new Promise(() => {})) });
    expect(await slow.send("does this change the nav?")).toBe("steered");
    expect(slow.posts).toEqual(["Not sure yet, I'll check after the tests."]);
    expect(slow.prompts[1]).not.toContain("working folder");

    const overRounds = setup({ folder: "/work/site", reply: (writing) => answer(writing, () => Promise.reject(new Error("Reached maximum number of turns (4)"))) });
    expect(await overRounds.send("does this change the nav?")).toBe("steered");
    expect(overRounds.posts).toEqual(["Not sure yet, I'll check after the tests."]);
  });

  it("queues the message as the person's next line when no quick reply comes and the turn cannot take it", async () => {
    const cannot = setup({ reply: () => Promise.reject(new Error("boom")), steers: false });
    expect(await cannot.send("hi?")).toBe("fallback");
    expect(cannot.turn.queued).toEqual(["Person: hi?"]);
    expect(cannot.turn.steered).toEqual([]);

    const refused = setup({ reply: () => Promise.reject(new Error("boom")), steerOutcome: "refused" });
    expect(await refused.send("hi?")).toBe("fallback");
    expect(refused.turn.queued).toEqual(["Person: hi?"]);
  });

  it("steers the message in with the same note when nobody can write a quick reply", async () => {
    const { replies, send, writer, turn } = setup({ writer: false });
    expect(replies.available(BOT, THREAD)).toBe(false);
    expect(await send("hi?")).toBe("fallback");
    expect(turn.steered[0]).toContain("it has had no reply yet");
    expect(turn.queued).toEqual([]);
    expect(writer).not.toHaveBeenCalled();
  });

  it("handles a thread's messages in the order they came", async () => {
    const order: string[] = [];
    let first = true;
    const { send, posts } = setup({
      reply: async () => {
        if (first) { first = false; await new Promise((resolve) => setTimeout(resolve, 30)); order.push("first"); return "Still on it."; }
        order.push("second");
        return "Sure, right after.";
      },
    });
    await Promise.all([send("how is it going?"), send("and the hotels too")]);
    expect(order).toEqual(["first", "second"]);
    expect(posts).toEqual(["Still on it.", "Sure, right after."]);
  });

  it("writes one reply per message, and nothing more when the main turn finishes", async () => {
    const { replies, posts, send, turn } = setup();
    replies.onEvent(event({ type: "turn.started" }));
    replies.onEvent(said("On it."));
    await send("are you doing this yourself?");
    replies.onEvent(event({ type: "item.completed", itemType: "assistant_text", text: "Here are the three cheapest flights." }));
    replies.onEvent(event({ type: "turn.completed", ok: true }));
    turn.running = false;
    await Promise.resolve();
    expect(posts).toHaveLength(1);
    expect(turn.steered).toHaveLength(1);
    expect(turn.queued).toEqual([]);
  });
});

describe("who gets a quick reply", () => {
  const facts: SideSendFacts = { personsOwn: true, spoken: false, images: false, command: false, room: false, oneOnOne: true, waitingOnPerson: false, writer: true };

  it("the person's own typed message in their one-to-one chat", () => {
    expect(repliesWhileWorking(facts)).toBe(true);
    expect(repliesWhileWorking({ ...facts, followUp: "steer" })).toBe(true);
  });

  it("never in a room: room messages keep queueing for the room's next turn", () => {
    expect(repliesWhileWorking({ ...facts, room: true })).toBe(false);
    expect(repliesWhileWorking({ ...facts, room: true, oneOnOne: false })).toBe(false);
  });

  it("never for apps, teammates, calls, images, slash commands, chosen waits, open questions or no writer", () => {
    expect(repliesWhileWorking({ ...facts, personsOwn: false })).toBe(false);
    expect(repliesWhileWorking({ ...facts, spoken: true })).toBe(false);
    expect(repliesWhileWorking({ ...facts, images: true })).toBe(false);
    expect(repliesWhileWorking({ ...facts, command: true })).toBe(false);
    expect(repliesWhileWorking({ ...facts, followUp: "queue" })).toBe(false);
    expect(repliesWhileWorking({ ...facts, followUp: "restart" })).toBe(false);
    expect(repliesWhileWorking({ ...facts, oneOnOne: false })).toBe(false);
    expect(repliesWhileWorking({ ...facts, waitingOnPerson: true })).toBe(false);
    expect(repliesWhileWorking({ ...facts, writer: false })).toBe(false);
  });
});
