import { describe, expect, it } from "vite-plus/test";
import type { SteerAside, SteerOutcome } from "../contracts.ts";
import { answeredNote, createQuickReplies, quickReplyFits, type AsideWriter, type QuickReplyEngine, type QuickReplyFacts, type QuickReplyRequest } from "./quick-replies.ts";

const typed: QuickReplyFacts = { text: "are you doing this yourself?", personsOwn: true, files: false, command: false, room: false, oneOnOne: true, waitingOnPerson: false };

describe("quickReplyFits", () => {
  it("takes a person's own typed message while the turn runs", () => {
    expect(quickReplyFits(typed)).toBe(true);
    expect(quickReplyFits({ ...typed, text: "x".repeat(4_000) })).toBe(true);
  });

  it("gives none to a message with files, a slash command, one over 4000 characters, a blank one or one sent at another priority", () => {
    expect(quickReplyFits({ ...typed, files: true })).toBe(false);
    expect(quickReplyFits({ ...typed, command: true })).toBe(false);
    expect(quickReplyFits({ ...typed, text: "x".repeat(4_001) })).toBe(false);
    expect(quickReplyFits({ ...typed, text: "   " })).toBe(false);
    expect(quickReplyFits({ ...typed, followUp: "queue" })).toBe(false);
    expect(quickReplyFits({ ...typed, personsOwn: false })).toBe(false);
  });
});

const request: QuickReplyRequest = { botId: "bot", threadId: "thread", messageId: "message-1", text: "what time is it there?", prompt: "what time is it there?" };

function harness(engine: QuickReplyEngine | null, steered: SteerOutcome = "steered", writer: AsideWriter | null = null) {
  const shown: Array<{ messageId: string; reply: string }> = [];
  const queued: string[] = [];
  const asides: SteerAside[] = [];
  const replies = createQuickReplies({
    engine: () => engine,
    writer: () => writer,
    botName: () => "Nova",
    transcript: () => [],
    savedResults: () => ({ bytes: () => null, redactedText: () => null }),
    canSteer: () => true,
    steer: async (_request, aside) => { asides.push(aside); return steered; },
    queue: (queuedRequest) => { queued.push(queuedRequest.messageId); },
    show: (_threadId, messageId, reply) => { shown.push({ messageId, reply }); },
  });
  return { replies, shown, queued, asides };
}

function heldQuestion() {
  let answer!: (text: string) => void;
  const asked: string[] = [];
  const engine: QuickReplyEngine = {
    builtIn: false,
    sideQuestion: (question) => { asked.push(question); return new Promise<string>((resolve) => { answer = resolve; }); },
  };
  return { engine, asked, answer: (text: string) => answer(text) };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createQuickReplies", () => {
  it("shows the engine's own quick reply under the message", async () => {
    const { replies, shown, asides } = harness({ builtIn: true });
    await replies.handle(request);
    expect(asides[0]).toMatchObject({ id: "message-1", quickReply: true });
    asides[0]!.reply("  Yes, on it.  ");
    expect(shown).toEqual([{ messageId: "message-1", reply: "Yes, on it." }]);
  });

  it("shows nothing when the turn reads the message before the reply comes", async () => {
    const { replies, shown, asides } = harness({ builtIn: true });
    await replies.handle(request);
    asides[0]!.read();
    asides[0]!.reply("Yes, on it.");
    expect(shown).toEqual([]);
  });

  it("Stop cancels a reply still being written", async () => {
    const question = heldQuestion();
    const { replies, shown } = harness(question.engine);
    const handled = replies.handle(request);
    await settled();
    replies.stop("thread");
    question.answer("It is 1 PM there.");
    await handled;
    expect(shown).toEqual([]);
  });

  it("asks the running engine with the aside prompt and shows its answer", async () => {
    const question = heldQuestion();
    const { replies, shown } = harness(question.engine);
    const handled = replies.handle(request);
    await settled();
    question.answer("It is 1 PM there.");
    await handled;
    expect(question.asked[0]).toMatch(/^<aside_instructions>\n[\s\S]*<\/aside_instructions>\n\nwhat time is it there\?$/);
    expect(shown).toEqual([{ messageId: "message-1", reply: "It is 1 PM there." }]);
  });

  it("queues a message the turn refuses, writes its reply from the conversation, and the queue taking it first cancels that reply", async () => {
    let answer!: (text: string) => void;
    const prompts: string[] = [];
    const writer: AsideWriter = (prompt) => { prompts.push(prompt); return new Promise<string>((resolve) => { answer = resolve; }); };
    const { replies, shown, queued } = harness({ builtIn: true }, "refused", writer);
    const handled = replies.handle(request);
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
