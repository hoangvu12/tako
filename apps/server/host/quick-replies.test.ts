import { describe, expect, it } from "vite-plus/test";
import type { RuntimeEvent, SteerAside, SteerOutcome } from "../contracts.ts";
import { answeredNote, createQuickReplies, whyNoQuickReply, type AsideWriter, type QuickReplyEngine, type QuickReplyFacts, type QuickReplyRequest } from "./quick-replies.ts";

const typed: QuickReplyFacts = { text: "are you doing this yourself?", personsOwn: true, files: false, command: false, room: false, oneOnOne: true, waitingOnPerson: false };

describe("whyNoQuickReply", () => {
  it("takes a person's own typed message while the turn runs", () => {
    expect(whyNoQuickReply(typed)).toBeNull();
    expect(whyNoQuickReply({ ...typed, text: "x".repeat(4_000) })).toBeNull();
  });

  it("names why a message with files, a slash command, one over 4000 characters, a blank one, one sent at another priority or not the person's own gets none", () => {
    expect(whyNoQuickReply({ ...typed, files: true })).toBe("it carries files");
    expect(whyNoQuickReply({ ...typed, command: true })).toBe("it opens with a command");
    expect(whyNoQuickReply({ ...typed, text: "x".repeat(4_001) })).toBe("over 4000 characters");
    expect(whyNoQuickReply({ ...typed, text: "   " })).toBe("a blank message");
    expect(whyNoQuickReply({ ...typed, followUp: "queue" })).toBe("sent to queue");
    expect(whyNoQuickReply({ ...typed, personsOwn: false })).toBe("not the person's own typed message");
  });
});

const request: QuickReplyRequest = { botId: "bot", threadId: "thread", messageId: "message-1", text: "what time is it there?", prompt: "what time is it there?" };

function held<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

interface Setup { engine?: QuickReplyEngine | null; engineLookup?: () => QuickReplyEngine | null; steered?: SteerOutcome | Promise<SteerOutcome>; writer?: AsideWriter | null; timeoutMs?: number }

function harness({ engine = null, engineLookup, steered = "steered", writer = null, timeoutMs }: Setup) {
  const shown: Array<{ messageId: string; reply: string }> = [];
  const queued: string[] = [];
  const asides: SteerAside[] = [];
  const replies = createQuickReplies({
    engine: engineLookup ?? (() => engine),
    writer: () => writer,
    botName: () => "Nova",
    transcript: () => [],
    savedResults: () => ({ bytes: () => null, redactedText: () => null }),
    canSteer: () => true,
    steer: async (_request, aside) => { asides.push(aside); return steered; },
    queue: (queuedRequest) => { queued.push(queuedRequest.messageId); },
    show: (_threadId, messageId, reply) => { shown.push({ messageId, reply }); },
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });
  const turn = (type: "turn.started" | "turn.completed", turnId = "turn-1") =>
    replies.onEvent({ type, threadId: "thread", turnId, eventId: "e", provider: "claudeAgent", createdAt: "" } as RuntimeEvent);
  return { replies, shown, queued, asides, turn };
}

const builtIn = (supported = true): QuickReplyEngine => ({ builtIn: Promise.resolve(supported) });

function heldQuestion() {
  let answer!: (text: string) => void;
  const asked: string[] = [];
  const engine: QuickReplyEngine = {
    builtIn: Promise.resolve(false),
    sideQuestion: (question) => { asked.push(question); return new Promise<string>((resolve) => { answer = resolve; }); },
  };
  return { engine, asked, answer: (text: string) => answer(text) };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("createQuickReplies", () => {
  it("shows the engine's own quick reply under the message, whole", async () => {
    const { replies, shown, asides } = harness({ engine: builtIn() });
    await replies.handle(request, () => {});
    expect(asides[0]).toMatchObject({ id: "message-1", quickReply: true });
    const long = `  ${"Yes, on it. ".repeat(500)}  `;
    asides[0]!.reply(long);
    expect(shown).toEqual([{ messageId: "message-1", reply: long.trim() }]);
  });

  it("steers only once the engine has said whether it writes the reply itself", async () => {
    const capability = held<boolean>();
    const { replies, asides } = harness({ engine: { builtIn: capability.promise } });
    const handled = replies.handle(request, () => {});
    await settled();
    expect(asides).toEqual([]);
    capability.resolve(true);
    await handled;
    expect(asides[0]?.quickReply).toBe(true);
  });

  it("still delivers a message whose reply was stopped while the engine was asked, without asking for a reply", async () => {
    const capability = held<boolean>();
    const { replies, shown, asides } = harness({ engine: { builtIn: capability.promise } });
    const handled = replies.handle(request, () => {});
    await settled();
    replies.stop("thread");
    capability.resolve(true);
    await handled;
    expect(asides[0]?.quickReply).toBe(false);
    asides[0]!.reply("Yes, on it.");
    expect(shown).toEqual([]);
  });

  it("shows nothing when the turn reads the message before the reply comes", async () => {
    const { replies, shown, asides } = harness({ engine: builtIn() });
    await replies.handle(request, () => {});
    asides[0]!.cancel();
    asides[0]!.reply("Yes, on it.");
    expect(shown).toEqual([]);
  });

  it("shows nothing once the turn the message went into ends", async () => {
    const { replies, shown, asides, turn } = harness({ engine: builtIn() });
    turn("turn.started");
    await replies.handle(request, () => {});
    turn("turn.completed");
    asides[0]!.reply("Yes, on it.");
    expect(shown).toEqual([]);
  });

  it("asks nothing when the turn ends while the steer is still on its way", async () => {
    const asked: string[] = [];
    const engine: QuickReplyEngine = { builtIn: Promise.resolve(false), sideQuestion: async (question) => { asked.push(question); return "It is 1 PM there."; } };
    const ack = held<SteerOutcome>();
    const { replies, shown, turn } = harness({ engine, steered: ack.promise });
    turn("turn.started");
    const handled = replies.handle(request, () => {});
    await settled();
    turn("turn.completed");
    ack.resolve("steered");
    await handled;
    expect(asked).toEqual([]);
    expect(shown).toEqual([]);
  });

  it("queues a message once, never steering it into the next turn, when its turn ends while the engine is asked", async () => {
    const capability = held<boolean>();
    const { replies, queued, asides, turn } = harness({ engine: { builtIn: capability.promise } });
    turn("turn.started", "turn-a");
    const handled = replies.handle(request, () => {});
    await settled();
    turn("turn.completed", "turn-a");
    turn("turn.started", "turn-b");
    capability.resolve(true);
    await handled;
    expect(asides).toEqual([]);
    expect(queued).toEqual(["message-1"]);
  });

  it("keeps a message stopped while the engine is asked out of the next turn until it is queued, and queues it once", async () => {
    const capability = held<boolean>();
    const { replies, queued, asides, turn } = harness({ engine: { builtIn: capability.promise } });
    turn("turn.started", "turn-a");
    const handled = replies.handle(request, () => {});
    await settled();
    replies.stop("thread");
    turn("turn.completed", "turn-a");
    turn("turn.started", "turn-b");
    expect(replies.routing("thread")).toEqual(["message-1"]);
    capability.resolve(true);
    await handled;
    expect(replies.routing("thread")).toEqual([]);
    expect(asides).toEqual([]);
    expect(queued).toEqual(["message-1"]);
  });

  it("lets a later message through only once an earlier one has reached the turn or the queue", async () => {
    const capability = held<boolean>();
    const { replies, asides } = harness({ engine: { builtIn: capability.promise } });
    const first = replies.inLine("thread");
    const handled = replies.handle(request, first.done);
    let through = false;
    const later = replies.inLine("thread").ready.then(() => { through = asides.length === 1; });
    await settled();
    capability.resolve(true);
    await Promise.all([handled, later]);
    expect(through).toBe(true);
  });

  it("frees the next send's place in line when finding the engine fails", async () => {
    const { replies } = harness({ engineLookup: () => { throw new Error("no engine for this chat"); } });
    const first = replies.inLine("thread");
    await replies.handle(request, first.done);
    let ready = false;
    void replies.inLine("thread").ready.then(() => { ready = true; });
    await settled();
    expect(ready).toBe(true);
  });

  it("keeps two messages waiting behind a third in the order they were sent", async () => {
    const capability = held<boolean>();
    const { replies, asides } = harness({ engine: { builtIn: capability.promise } });
    const a = replies.inLine("thread");
    const handledA = replies.handle(request, a.done);
    const b = replies.inLine("thread");
    const handledB = b.ready.then(() => replies.handle({ ...request, messageId: "message-2" }, b.done));
    const seenByC = replies.inLine("thread").ready.then(() => asides.map((aside) => aside.id));
    capability.resolve(true);
    await Promise.all([handledA, handledB]);
    expect(await seenByC).toEqual(["message-1", "message-2"]);
  });

  it("keeps a message out of other turns only while its way in is still being decided", async () => {
    const capability = held<boolean>();
    const { replies } = harness({ engine: { builtIn: capability.promise } });
    const handled = replies.handle(request, () => {});
    await settled();
    expect(replies.routing("thread")).toEqual(["message-1"]);
    capability.resolve(true);
    await handled;
    expect(replies.routing("thread")).toEqual([]);
  });

  it("still writes the reply of a message the ending turn refused, which waits in the queue", async () => {
    const ack = held<SteerOutcome>();
    const writer: AsideWriter = async () => "It is 1 PM there.";
    const { replies, shown, queued, turn } = harness({ engine: builtIn(false), steered: ack.promise, writer });
    turn("turn.started");
    const handled = replies.handle(request, () => {});
    await settled();
    turn("turn.completed");
    ack.resolve("refused");
    await handled;
    expect(queued).toEqual(["message-1"]);
    expect(shown).toEqual([{ messageId: "message-1", reply: "It is 1 PM there." }]);
  });

  it("gives up its set time after the send, the steer's wait included", async () => {
    const ack = held<SteerOutcome>();
    const engine: QuickReplyEngine = { builtIn: Promise.resolve(false), sideQuestion: async () => "It is 1 PM there." };
    const { replies, shown } = harness({ engine, steered: ack.promise, timeoutMs: 20 });
    const handled = replies.handle(request, () => {});
    await after(40);
    ack.resolve("steered");
    await handled;
    expect(shown).toEqual([]);
  });

  it("gives up on the engine's own reply when it never comes in time", async () => {
    const { replies, shown, asides } = harness({ engine: builtIn(), timeoutMs: 20 });
    await replies.handle(request, () => {});
    await after(40);
    asides[0]!.reply("Yes, on it.");
    expect(shown).toEqual([]);
  });

  it("drops a blank reply for good", async () => {
    const { replies, shown, asides } = harness({ engine: builtIn() });
    await replies.handle(request, () => {});
    asides[0]!.reply("   ");
    asides[0]!.reply("Yes, on it.");
    expect(shown).toEqual([]);
  });

  it("Stop cancels a reply still being written", async () => {
    const question = heldQuestion();
    const { replies, shown } = harness({ engine: question.engine });
    const handled = replies.handle(request, () => {});
    await settled();
    replies.stop("thread");
    question.answer("It is 1 PM there.");
    await handled;
    expect(shown).toEqual([]);
  });

  it("asks the running engine with the aside prompt and shows its answer", async () => {
    const question = heldQuestion();
    const { replies, shown } = harness({ engine: question.engine });
    const handled = replies.handle(request, () => {});
    await settled();
    question.answer("It is 1 PM there.");
    await handled;
    expect(question.asked[0]).toMatch(/^<aside_instructions>\n[\s\S]*<\/aside_instructions>\n\nwhat time is it there\?$/);
    expect(shown).toEqual([{ messageId: "message-1", reply: "It is 1 PM there." }]);
  });

  it("writes the reply beside a turn whose engine has no side question", async () => {
    const prompts: string[] = [];
    const writer: AsideWriter = async (prompt) => { prompts.push(prompt); return "It is 1 PM there."; };
    const { replies, shown } = harness({ writer });
    await replies.handle(request, () => {});
    expect(prompts[0]).toContain("<aside_instructions>");
    expect(shown).toEqual([{ messageId: "message-1", reply: "It is 1 PM there." }]);
  });

  it("queues a message the turn refuses, writes its reply from the conversation, and the queue taking it first cancels that reply", async () => {
    let answer!: (text: string) => void;
    const prompts: string[] = [];
    const writer: AsideWriter = (prompt) => { prompts.push(prompt); return new Promise<string>((resolve) => { answer = resolve; }); };
    const { replies, shown, queued } = harness({ engine: builtIn(), steered: "refused", writer });
    const handled = replies.handle(request, () => {});
    await settled();
    expect(queued).toEqual(["message-1"]);
    expect(prompts[0]).toContain("<aside_instructions>");
    replies.read("message-1");
    answer("It is 1 PM there.");
    await handled;
    expect(shown).toEqual([]);
  });
});

describe("answeredNote", () => {
  it("quotes the reply in Claude Code's own words", () => {
    expect(answeredNote("Lima.")).toBe(`<system-reminder>
The user sent a message while you were working. It comes with this note, and you already answered it.
The user has read this reply of yours: "Lima."
Treat the reply as said. Act on the message if it asks for something, and answer anything that the reply did not cover. Come back to the reply only to correct it or to add what it could not know. If that leaves nothing to say or do, ask in a few words what the user wants next. Never repeat the reply, and never mention this note or that you already answered.
</system-reminder>`);
  });
});
