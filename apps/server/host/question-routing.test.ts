import { describe, expect, it } from "vite-plus/test";

import type { HandoffView } from "../coordinator.ts";
import type { BotRecord, Message } from "../store.ts";
import { createQuestionRouting, type QuestionRoutingDeps } from "./question-routing.ts";

const bot = (id: string, name: string, extra: Partial<BotRecord> = {}) => ({ id, name, color: "teal", ...extra }) as BotRecord;
const FUCHS = bot("fuchs", "Fuchs", { chiefOfStaff: true });
const DACHS = bot("dachs", "Dachs");
const OTTER = bot("otter", "Otter");

function world(options: { live?: string[]; steers?: boolean; takesAnswers?: boolean; unattended?: string[]; ownerDriven?: string[]; request?: string } = {}) {
  const threads = new Map<string, Message[]>();
  let ids = 0;
  const rows = (threadId: string) => threads.get(threadId) ?? [];
  const tasks: Record<string, Array<{ threadId: string; title: string; activity?: string; archivedAt?: number; openedBy?: { botId: string } }>> = { dachs: [
    { threadId: "work", title: "Fix" }, { threadId: "other-work", title: "Other" },
    // The person's own chats with Dachs, one archived, and a thread Fuchs opened on Dachs.
    { threadId: "chat", title: "Dachs", activity: "waiting-on-you" }, { threadId: "old-chat", title: "Old", activity: "waiting-on-you", archivedAt: 1 },
    { threadId: "chief-work", title: "Chief", activity: "waiting-on-you", openedBy: { botId: "fuchs" } }] };
  const store = {
    tasks: (botId: string) => tasks[botId] ?? [],
    taskByThread: (botId: string, threadId: string) => (tasks[botId] ?? []).find((task) => task.threadId === threadId),
    messagesFor: rows,
    appendMessage: (threadId: string, message: Omit<Message, "id" | "at">) => {
      const full = { id: `m${++ids}`, at: 1_000 + ids, ...message } as Message;
      threads.set(threadId, [...rows(threadId), full]);
      return full;
    },
    patchMessage: (threadId: string, id: string, patch: Partial<Message>) => {
      const list = rows(threadId);
      const at = list.findIndex((message) => message.id === id);
      list[at] = { ...list[at]!, ...patch };
      return list[at]!;
    },
  };
  const nodes = new Map<string, HandoffView>();
  const node = (over: Partial<HandoffView>): HandoffView => {
    const made = { id: "as_1", rootId: "root", parentId: "root", threadId: "work", botId: "dachs", job: true, requester: { kind: "bot_turn", botId: "fuchs", threadId: "inbox" }, text: "Fix it", createdAt: 1_000,
      status: "waiting", result: "", reported: false, executions: 1, approvalGranted: false, kind: "work", restarts: 0, mode: "work", reply: "resume", ...over } as HandoffView;
    nodes.set(made.id, made);
    return made;
  };
  const answeredLive: Array<{ threadId: string; requestId: string; text: string }> = [];
  const steered: Array<{ threadId: string; text: string }> = [];
  const deps: QuestionRoutingDeps = {
    store: store as unknown as QuestionRoutingDeps["store"],
    active: () => [...nodes.values()],
    name: (id) => [FUCHS, DACHS, OTTER].find((one) => one.id === id)?.name,
    live: (_threadId, requestId) => (options.live ?? []).includes(requestId),
    unattended: (_botId, threadId) => (options.unattended ?? []).includes(threadId),
    answerLive: async (threadId, requestId, text) => { if (options.takesAnswers === false) return false; answeredLive.push({ threadId, requestId, text }); return true; },
    steer: async (threadId, text) => { if (options.steers === false) return false; steered.push({ threadId, text }); return true; },
    ownerDriven: (_botId, threadId) => (options.ownerDriven ?? []).includes(threadId),
    request: () => options.request ?? "line-1",
  };
  return { routing: createQuestionRouting(deps), store, rows, node, answeredLive, steered };
}

describe("at Full access a question asked with an ask tool", () => {
  it("is not asked in work the person started and a bot handed on: the bot takes its default or hands the question to its requester", () => {
    const w = world();
    w.node({ status: "running", origin: { kind: "user", request: "Export the report" } });
    expect(w.routing.notAsked({ botId: "dachs", threadId: "work", level: "full", question: "CSV or Excel?" }))
      .toBe("Not asked: at this level nobody is interrupted. Take the sensible default yourself, carry on, and say in one plain line what you chose. "
        + "If you truly cannot choose, end your turn with NEEDS INPUT: and the question: @Fuchs answers it, or asks the person.");
  });

  it("still reaches the person when only they can give it, below Full access, in their own chat, and in work an outside event started", () => {
    const w = world();
    w.node({ status: "running" });
    expect(w.routing.notAsked({ botId: "dachs", threadId: "work", level: "full", question: "Please sign in to the bank portal" })).toBeUndefined();
    expect(w.routing.notAsked({ botId: "dachs", threadId: "work", level: "full", question: "Soll ich die Rechnung bezahlen?" })).toBeUndefined();
    expect(w.routing.notAsked({ botId: "dachs", threadId: "work", level: "ask", question: "CSV or Excel?" })).toBeUndefined();
    expect(w.routing.notAsked({ botId: "dachs", threadId: "chat", level: "full", question: "CSV or Excel?" })).toBeUndefined();
    const hooked = world();
    hooked.node({ status: "running", origin: { kind: "outside" } });
    expect(hooked.routing.notAsked({ botId: "dachs", threadId: "work", level: "full", question: "CSV or Excel?" })).toBeUndefined();
  });
});

describe("at Full access, in a turn the owner drove in their own chat", () => {
  const DECIDE = "Not asked: the person wants you to decide choices like this yourself. Pick what best fits their request, what they said before and your memory, carry on, and say in one plain line what you chose so they can change it. Ask again only for something only they know that you cannot look up.";

  const own = (question: string, labels = ["This one", "That one"]) =>
    ({ ownAsk: true as const, summary: question, questions: [{ question, options: labels.map((label) => ({ label })) }] });
  const ask = (w: ReturnType<typeof world>, question: string, asked: Parameters<ReturnType<typeof world>["routing"]["notAsked"]>[0]["asked"] = own(question), level: "full" | "ask" | "auto" = "full") =>
    w.routing.notAsked({ botId: "dachs", threadId: "chat", level, question, asked });

  it("answers the first reversible choice of a request with decide-and-carry-on, and lets a second ask through", () => {
    const w = world({ ownerDriven: ["chat"] });
    expect(ask(w, "Table or bullet points for the summary?")).toBe(DECIDE);
    expect(ask(w, "Which week do you mean, this or next?")).toBeUndefined();
    const next = world({ ownerDriven: ["chat"], request: "line-2" });
    expect(ask(next, "Formal or casual tone?")).toBe(DECIDE);
    const flat = world({ ownerDriven: ["chat"] });
    expect(ask(flat, "Table or bullets?", { ownAsk: true, summary: "Table or bullets?", choices: ["Table", "Bullets"] })).toBe(DECIDE);
  });

  it("still asks before deleting, spending, sending or anything only the person has, and below Full access or when the owner did not drive it", () => {
    const w = world({ ownerDriven: ["chat"] });
    for (const question of ["Delete the 40 old drafts?", "This can't be undone. Go ahead?", "Upgrade to the paid plan?", "Send this reply to Anna?",
      "Post it to the team channel?", "Should I sign in to your bank?", "Which of your Gmail accounts should I use?", "Soll ich die alten Dateien löschen?"]) {
      expect(ask(w, question), question).toBeUndefined();
    }
    expect(ask(w, "What should I do with the old drafts?", own("What should I do with the old drafts?", ["Delete them", "Keep them"]))).toBeUndefined();
    expect(ask(w, "Table or bullets?", undefined, "ask")).toBeUndefined();
    expect(ask(w, "Table or bullets?", undefined, "auto")).toBeUndefined();
    expect(ask(world(), "Table or bullets?")).toBeUndefined();
  });

  it("never hands back an engine's own question, plan approval or prompt, a free-text ask, or a restored card", () => {
    const question = "Which file should I update?";
    const native = { summary: question, questions: [{ question, options: [{ label: "README" }, { label: "Guide" }] }] };
    expect(ask(world({ ownerDriven: ["chat"] }), question, native)).toBeUndefined();
    expect(ask(world({ ownerDriven: ["chat"] }), question, { ownAsk: true, summary: question, questions: [{ question, options: [] }] })).toBeUndefined();
    expect(ask(world({ ownerDriven: ["chat"] }), question, { ownAsk: true, summary: question, choices: ["README"] })).toBeUndefined();
    expect(world({ ownerDriven: ["chat"] }).routing.notAsked({ botId: "dachs", threadId: "chat", level: "full", question })).toBeUndefined();
  });
});

describe("a Chief's answer, for the person, to a question a teammate asks them", () => {
  const QUESTION = "Soll ich die alte Version behalten?";
  const asks = (w: ReturnType<typeof world>, threadId: string, question = QUESTION, requestId = "req-p") =>
    w.store.appendMessage(threadId, { role: "bot", kind: "options", text: question, card: { title: "Dachs has a question", subtitle: question, options: ["Ja", "Nein"], requestId, requestType: "question" } });
  const answer = (w: ReturnType<typeof world>, threadId: string) =>
    w.routing.answerForPerson({ sender: FUCHS, senderThreadId: "inbox", target: DACHS, threadId, message: "Ja, behalten" });

  it("answers the card in the person's own chat with the teammate, and the card and the Chief's chat say who answered", async () => {
    const w = world({ live: ["req-p"] });
    asks(w, "chat");
    const receipt = await answer(w, "chat");
    expect(receipt).toMatchObject({ botId: "dachs", outcome: "injected", threadId: "chat" });
    expect(receipt?.detail).toBe(`answered its question "${QUESTION}" for the person; it carries on with your answer, and the person can still give their own in that thread`);
    expect(w.answeredLive).toEqual([{ threadId: "chat", requestId: "req-p", text: "@Fuchs answered for the person: Ja, behalten" }]);
    expect(w.rows("chat")[0]!.card).toMatchObject({ answered: "answer", answeredText: "Ja, behalten", answeredBy: { kind: "bot", name: "Fuchs" } });
    expect(w.rows("inbox")).toEqual([expect.objectContaining({ event: { kind: "answered-for-you", peer: { botId: "dachs", name: "Dachs" } } })]);
  });

  it("leaves to the usual thread rules a thread with no live question, one only the person can answer, an archived one and one the Chief opened", async () => {
    const idle = world();
    asks(idle, "chat");
    expect(await answer(idle, "chat"), "the card's turn no longer waits on it").toBeUndefined();
    const theirs = world({ live: ["req-p"] });
    asks(theirs, "chat", "Please sign in to the bank portal");
    expect(await answer(theirs, "chat")).toBeUndefined();
    const w = world({ live: ["req-p"] });
    for (const threadId of ["old-chat", "chief-work", "nowhere"]) {
      asks(w, threadId);
      expect(await answer(w, threadId), threadId).toBeUndefined();
    }
    expect([...idle.answeredLive, ...theirs.answeredLive, ...w.answeredLive]).toEqual([]);
  });

  it("leaves with the person, and does not list, a question in work an outside event started", async () => {
    const w = world({ live: ["req-p"], unattended: ["chat"] });
    asks(w, "chat");
    expect(await answer(w, "chat")).toBeUndefined();
    expect(w.routing.waitingForPerson(FUCHS, [DACHS])).toEqual([]);
    expect(w.answeredLive).toEqual([]);
  });

  it("says nothing was sent when the question was answered meanwhile", async () => {
    const w = world({ live: ["req-p"], takesAnswers: false });
    asks(w, "chat");
    expect(await answer(w, "chat")).toMatchObject({ outcome: "failed", detail: `Dachs's question "${QUESTION}" was answered or closed meanwhile; nothing was sent` });
    expect(w.rows("chat")[0]!.card!.answered).toBeUndefined();
    expect(w.rows("inbox")).toEqual([]);
  });

  it("lists the questions teammates wait on the person for, leaving out threads the Chief opened, archived ones and ones it may not read", () => {
    const w = world({ live: ["req-p"] });
    for (const threadId of ["chat", "old-chat", "chief-work"]) asks(w, threadId);
    const waiting = w.routing.waitingForPerson(FUCHS, [DACHS, OTTER]);
    expect(waiting).toEqual([{ botId: DACHS.id, bot: "Dachs", threadId: "chat", thread: "Dachs", question: QUESTION, since: expect.any(Number) }]);
    // Since when: the card's own time, so a Chief can say how long it has waited.
    expect(waiting[0]!.since).toBe(w.rows("chat").find((row) => row.card)!.at);
    expect(w.routing.waitingForPerson(FUCHS, [DACHS], (threadId) => threadId !== "chat")).toEqual([]);
  });
});

describe("what the asking bot sends to a job whose turn runs", () => {
  const FROM = { botId: "fuchs", name: "Fuchs" };
  const send = (w: ReturnType<typeof world>, job = w.node({ status: "running" })) =>
    w.routing.intoTurn(job, FROM, "Excel, please", (asked) => (asked ? `Fuchs on "${asked}": Excel, please` : "Fuchs adds: Excel, please"), () => {});
  const asks = (w: ReturnType<typeof world>, question: string) =>
    w.store.appendMessage("work", { role: "bot", kind: "options", text: question, card: { title: "Dachs has a question", subtitle: question, options: ["CSV", "Excel"], requestId: "req-1", requestType: "question" } });

  it("answers the question card that turn waits on, and the card says which bot answered", async () => {
    const w = world({ live: ["req-1"] });
    asks(w, "CSV or Excel?");
    expect(await send(w)).toBe(true);
    expect(w.answeredLive).toEqual([{ threadId: "work", requestId: "req-1", text: 'Fuchs on "CSV or Excel?": Excel, please' }]);
    expect(w.rows("work")[0]!.card).toMatchObject({ answered: "answer", answeredText: "Excel, please", answeredBy: { kind: "bot", name: "Fuchs" } });
    expect(w.steered).toEqual([]);
  });

  it("leaves a question only the person can answer to them", async () => {
    const w = world({ live: ["req-1"] });
    asks(w, "Which email account should be connected — Gmail or another provider?");
    expect(await send(w)).toBe(false);
    expect(w.answeredLive).toEqual([]);
    expect(w.rows("work")[0]!.card!.answered).toBeUndefined();
  });

  it("reaches a turn that asks nothing at its next step, unless its engine cannot take it now or the turn is over", async () => {
    const w = world();
    expect(await send(w)).toBe(true);
    expect(w.steered).toEqual([{ threadId: "work", text: "Fuchs adds: Excel, please" }]);
    expect(await send(world({ steers: false }))).toBe(false);
    const parked = world();
    expect(await send(parked, parked.node({ status: "waiting" }))).toBe(false);
    expect(parked.steered).toEqual([]);
  });
});
