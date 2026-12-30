import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { flushDecisionLog } from "../decision-log.ts";
import { cardKind } from "../../../packages/shared/kinds-of.ts";
import { emailProblemText, type EmailReview } from "../../../packages/shared/email-review.ts";
import type { OptionCardData } from "../../../packages/shared/wire.ts";
import en from "../../web/src/locales/en.json" with { type: "json" };
import { fileNow, type MailFile } from "./attachments.ts";
import { createEmailCards, type CardEmail, type EmailCardsDeps, type MailOutcome } from "./cards.ts";

let dir: string;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  dir = mkdtempSync(join(tmpdir(), "email-cards-"));
});
afterEach(async () => {
  vi.useRealTimers();
  await flushDecisionLog(dir);
  rmSync(dir, { recursive: true, force: true });
});

const bot = { id: "b1", name: "Scout" };
const REVIEW: EmailReview = { app: "Email", from: "me@shop.example", to: ["ana@example.com"], subject: "Friday", body: "See you at 5." };
const call = (text = "See you at 5.") => ({ slug: "EMAIL_SEND_MESSAGE", arguments: { to: ["ana@example.com"], subject: "Friday", text } });

function place() {
  const rows: Array<{ id: string; threadId: string; card: OptionCardData }> = [];
  let changed: (change: { type: string; threadId?: string; botId?: string }) => void = () => {};
  const store = {
    appendMessage: (threadId: string, message: { card: OptionCardData }) => {
      const row = { id: `m${rows.length + 1}`, threadId, card: message.card };
      rows.push(row);
      return row;
    },
    bot: () => bot,
    messagesFor: (threadId: string) => rows.filter((row) => row.threadId === threadId),
    patchMessage: (_threadId: string, id: string, patch: { card: OptionCardData }) => { rows.find((row) => row.id === id)!.card = patch.card; },
    onChange: (listener: typeof changed) => { changed = listener; return () => {}; },
  } as unknown as EmailCardsDeps["store"];
  const sent: Array<{ email: CardEmail; files: MailFile[] }> = [];
  const turns: string[] = [];
  const state = { busy: false, outcome: { outcome: "sent" } as MailOutcome | Promise<MailOutcome> };
  const start = () => createEmailCards({
    store, dataDir: dir,
    send: async (email, files) => { sent.push({ email, files }); return state.outcome; },
    held: () => false, busy: () => state.busy,
    startTurn: async (_botId, threadId) => { turns.push(threadId); },
  });
  const ask = (cards: ReturnType<typeof start>, more: Partial<Parameters<ReturnType<typeof start>["ask"]>[0]> = {}) => cards.ask({ bot, threadId: "t1", call: call(), review: REVIEW, files: [], ...more });
  const card = (index = 0) => rows[index]!.card;
  const tap = (cards: ReturnType<typeof start>, behavior: "allow" | "deny" | "answer", more: { edits?: unknown; revision?: number } = {}, index = 0) =>
    cards.answer({ threadId: rows[index]!.threadId, requestId: card(index).requestId!, behavior, revision: card(index).revision, ...more });
  const settled = () => vi.advanceTimersByTimeAsync(1_000);
  return { rows, sent, turns, state, start, ask, card, tap, settled, change: (event: Parameters<typeof changed>[0]) => changed(event) };
}

describe("an email that waits on its card", () => {
  it("tells the bot at once that nothing was sent, sends on the person's tap, and tells the bot once", async () => {
    const at = place(), cards = at.start();
    expect(at.ask(cards)).toMatch(/has not sent this yet/);
    expect(at.card()).toMatchObject({ title: "Send this email?", waits: true, email: REVIEW });
    expect(at.sent).toEqual([]);

    expect(at.tap(cards, "allow")).toMatchObject({ status: 200, body: { outcome: "allowed-once" } });
    await at.settled();
    expect(at.sent).toMatchObject([{ email: { call: call() } }]);
    expect(at.card()).toMatchObject({ answered: "allow", sendResult: { state: "sent" } });
    expect(at.turns).toEqual(["t1"]);
    expect(cards.takeNews("t1")).toMatch(/The person sent your email to ana@example\.com \("Friday"\), as you wrote it/);
    cards.onTurnEnd("t1", true);
    await at.settled();
    expect(cards.takeNews("t1")).toBe("");
    expect(at.turns).toHaveLength(1);
  });

  it("asks as a message to someone, also when it has no preview", () => {
    const at = place(), cards = at.start();
    at.ask(cards, { review: null });
    expect(at.card().email).toBeUndefined();
    expect(cardKind(at.card())).toBe("message");
  });

  it("goes out as the person edited it on another device, and the bot hears the text that went out", async () => {
    const at = place(), cards = at.start();
    at.ask(cards);
    const before = at.card().revision;
    expect(at.tap(cards, "answer", { edits: { to: ["kim@example.com"], body: "See you at 6." } })).toMatchObject({ status: 200 });
    expect(at.card()).toMatchObject({ email: { to: ["kim@example.com"], subject: "Friday", body: "See you at 6." } });
    expect(at.sent).toEqual([]);

    expect(at.tap(cards, "allow", { revision: before }), "a device that still shows the old text").toMatchObject({ status: 409 });
    expect(at.tap(cards, "allow", { revision: undefined }), "a tap that saw no text").toMatchObject({ status: 409 });
    await at.settled();
    expect(at.sent).toEqual([]);
    at.tap(cards, "allow");
    await at.settled();
    expect(at.sent).toMatchObject([{ email: { call: { arguments: { to: ["kim@example.com"], subject: "Friday", text: "See you at 6." } } } }]);
    expect(cards.takeNews("t1")).toMatch(/with changes of their own[\s\S]*To kim@example\.com\nSubject Friday\n\nSee you at 6\./);
  });

  it("refuses edits that reach nobody or hold an address that is not one", async () => {
    const at = place(), cards = at.start();
    at.ask(cards);
    for (const edits of [{ to: ["nobody"] }, { to: [] }, { body: " " }]) expect(at.tap(cards, "allow", { edits }), JSON.stringify(edits)).toMatchObject({ status: 400 });
    await at.settled();
    expect(at.sent).toEqual([]);
    expect(at.card().answered).toBeUndefined();
  });

  it("sends once when two devices tap", async () => {
    const at = place(), cards = at.start();
    at.ask(cards);
    at.tap(cards, "allow");
    expect(at.tap(cards, "allow")).toMatchObject({ body: { outcome: "allowed-once", alreadySettled: true } });
    expect(at.tap(cards, "deny")).toMatchObject({ body: { outcome: "allowed-once", alreadySettled: true } });
    await at.settled();
    expect(at.sent).toHaveLength(1);
    expect(at.card()).toMatchObject({ answered: "allow", sendResult: { state: "sent" } });
  });

  it("still waits after a restart, edits included", async () => {
    const at = place(), before = at.start();
    at.ask(before);
    at.tap(before, "answer", { edits: { body: "See you at 6." } });
    const after = at.start();
    after.start();
    expect(at.turns).toEqual([]);
    at.tap(after, "allow");
    await at.settled();
    expect(at.sent).toMatchObject([{ email: { call: { arguments: { text: "See you at 6." } } } }]);
  });

  it("a restart while it was going out reads as unsure and never sends again", async () => {
    const at = place(), before = at.start();
    at.ask(before);
    at.state.outcome = new Promise(() => {});
    at.tap(before, "allow");
    await at.settled();
    expect(at.card()).toMatchObject({ answered: "allow", sendResult: { state: "sending" } });

    const after = at.start();
    after.start();
    await at.settled();
    expect(at.card()).toMatchObject({ sendResult: { state: "unknown" } });
    expect(at.tap(after, "allow")).toMatchObject({ body: { alreadySettled: true } });
    await at.settled();
    expect(at.sent).toHaveLength(1);
    expect(at.turns).toEqual(["t1"]);
    expect(after.takeNews("t1")).toMatch(/It may have\. Do not send it again/);
  });

  it("a file that changed after the card was made sends nothing and opens the card again with the file as it is", async () => {
    const at = place(), cards = at.start();
    const path = join(dir, "plan.pdf");
    writeFileSync(path, "first");
    const file = fileNow(path)!;
    at.ask(cards, { files: [file], review: { ...REVIEW, files: [{ name: "plan.pdf", size: 5 }] } });
    writeFileSync(path, "other!");
    const seen = at.card().revision;
    at.tap(cards, "allow");
    await at.settled();
    expect(at.sent).toEqual([]);
    expect(at.card()).toMatchObject({ emailProblem: { kind: "changed", what: "plan.pdf" }, email: { files: [{ name: "plan.pdf", size: 6 }] } });
    expect(at.card().answered).toBeUndefined();
    expect(at.turns).toEqual([]);
    expect(at.tap(cards, "allow", { revision: seen })).toMatchObject({ status: 409 });

    at.tap(cards, "allow");
    await at.settled();
    expect(at.sent.map(({ files }) => files.map(({ name, bytes }) => [name, Buffer.from(bytes).toString()]))).toEqual([[["plan.pdf", "other!"]]]);
    expect(at.card().emailProblem).toBeUndefined();
  });

  it("a file that is gone sends nothing and says so", async () => {
    const at = place(), cards = at.start();
    const path = join(dir, "plan.pdf");
    writeFileSync(path, "first");
    at.ask(cards, { files: [fileNow(path)!] });
    rmSync(path);
    at.tap(cards, "allow");
    await at.settled();
    expect(at.sent).toEqual([]);
    expect(at.card()).toMatchObject({ emailProblem: { kind: "gone", what: "plan.pdf" } });
  });

  it("a refused send opens the card again with the reason and counts nothing, and can be sent once more", async () => {
    const at = place(), cards = at.start();
    at.ask(cards);
    at.state.outcome = { outcome: "failed", reason: "Mailbox full." };
    at.tap(cards, "allow");
    await at.settled();
    expect(at.card()).toMatchObject({ emailProblem: { kind: "failed", reason: "Mailbox full." } });
    expect(at.card().answered).toBeUndefined();
    expect(at.card().sendResult).toBeUndefined();
    expect(at.turns).toEqual([]);
    at.state.outcome = { outcome: "sent", refused: ["ana@example.com"] };
    at.tap(cards, "allow");
    await at.settled();
    expect(at.card()).toMatchObject({ sendResult: { state: "sent", refused: ["ana@example.com"] } });
    expect(cards.takeNews("t1")).toMatch(/did not reach ana@example\.com/);
  });

  it("opens again with what the mailbox holds now, and the next tap sends that", async () => {
    const at = place(), cards = at.start();
    at.ask(cards);
    at.state.outcome = { outcome: "changed", what: "The draft", review: { ...REVIEW, body: "See you at 6." } };
    at.tap(cards, "allow");
    await at.settled();
    expect(at.card()).toMatchObject({ email: { body: "See you at 6." }, emailProblem: { kind: "changed", what: "The draft" } });
    const now = { ...call(), slug: "EMAIL_FROM_THE_NEW_ACCOUNT" };
    at.state.outcome = { outcome: "failed", reason: "Another sign-in.", nextTap: { call: now, review: { ...REVIEW, from: "new@shop.example" } } };
    at.tap(cards, "allow");
    await at.settled();
    expect(at.card()).toMatchObject({ email: { from: "new@shop.example" }, emailProblem: { kind: "failed", reason: "Another sign-in." } });
    at.state.outcome = { outcome: "sent" };
    at.tap(cards, "allow");
    await at.settled();
    expect(at.sent.at(-1)!.email.call.slug).toBe("EMAIL_FROM_THE_NEW_ACCOUNT");
    expect(cards.takeNews("t1")).toMatch(/with changes of their own/);
  });

  it("Don't send sends nothing, starts no turn, and the bot hears it with its next one", async () => {
    const at = place(), cards = at.start();
    at.ask(cards);
    expect(at.tap(cards, "deny", { revision: undefined })).toMatchObject({ body: { outcome: "rejected" } });
    await at.settled();
    expect(at.card()).toMatchObject({ answered: "deny", send: { declined: true } });
    expect([at.sent, at.turns]).toEqual([[], []]);
    expect(cards.takeNews("t2")).toBe("");
    expect(cards.takeNews("t1")).toMatch(/decided not to send your email/);
  });

  it("waits for the running turn before it tells the bot, and tries once when that turn fails", async () => {
    const at = place(), cards = at.start();
    at.ask(cards);
    at.state.busy = true;
    at.tap(cards, "allow");
    await at.settled();
    expect(at.turns).toEqual([]);
    at.state.busy = false;
    cards.onTurnEnd("t1", true);
    await at.settled();
    expect(at.turns).toEqual(["t1"]);
    cards.takeNews("t1");
    cards.onTurnEnd("t1", false);
    await at.settled();
    expect(at.turns).toHaveLength(1);
    expect(cards.takeNews("t1"), "kept for the next turn").toMatch(/The person sent your email/);
  });
  it("tells the bot once the turn before has settled, however long that takes", async () => {
    const at = place(), cards = at.start();
    at.ask(cards);
    at.state.busy = true;
    cards.onTurnEnd("t1", true);
    at.tap(cards, "allow");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(at.turns).toEqual([]);
    at.state.busy = false;
    await at.settled();
    expect(at.turns).toEqual(["t1"]);
  });

  it("makes one card for the same email, and one each for different ones", () => {
    const at = place(), cards = at.start();
    at.ask(cards);
    expect(at.ask(cards)).toMatch(/already on a card/);
    expect(at.rows).toHaveLength(1);
    at.ask(cards, { call: call("Another text.") });
    expect(at.rows).toHaveLength(2);
    at.tap(cards, "deny", {}, 0);
    expect(at.card(1).answered).toBeUndefined();
  });

  it("is named by its subject, or by who gets it, for as long as it waits", () => {
    const at = place(), cards = at.start();
    at.ask(cards);
    at.ask(cards, { call: call("No subject."), review: { ...REVIEW, subject: "" } });
    at.ask(cards, { bot: { id: "b2", name: "Rook" }, threadId: "t2" });
    expect(cards.waitingOf("b1")).toEqual(["Friday", "ana@example.com"]);
    at.tap(cards, "deny");
    expect(cards.waitingOf("b1")).toEqual(["ana@example.com"]);
  });

  it("goes with its chat, and a card whose email is gone sends nothing", async () => {
    const at = place(), cards = at.start();
    at.ask(cards);
    at.change({ type: "thread.deleted", threadId: "t1" });
    expect(at.tap(at.start(), "allow")).toMatchObject({ body: { outcome: "unavailable" } });
    await at.settled();
    expect(at.sent).toEqual([]);
    expect(at.card()).toMatchObject({ answered: "unavailable" });
  });

  it.each<MailOutcome>([{ outcome: "sent" }, { outcome: "failed", reason: "Mailbox full." }])("is forgotten when its chat is deleted while it goes out ($outcome)", async (outcome) => {
    const at = place(), cards = at.start();
    at.ask(cards);
    let answer: (outcome: MailOutcome) => void = () => {};
    at.state.outcome = new Promise((resolve) => { answer = resolve; });
    at.tap(cards, "allow");
    await at.settled();
    at.change({ type: "thread.deleted", threadId: "t1" });
    answer(outcome);
    await at.settled();
    const restarted = at.start();
    restarted.start();
    expect(restarted.waitingOf("b1")).toEqual([]);
    expect(restarted.takeNews("t1")).toBe("");
    at.tap(restarted, "allow");
    await at.settled();
    expect(at.sent).toHaveLength(1);
    expect(at.turns).toEqual([]);
  });

  it("shows the whole text of an email it can't read field by field", () => {
    const p = place();
    const html = `<p>${"Hello there. ".repeat(60)}</p><p>The end.</p>`;
    p.ask(p.start(), { review: null, call: { slug: "EMAIL_SEND_MESSAGE", arguments: { to: ["ana@example.com"], subject: "Friday", html } as never } });
    expect(p.card().subtitle).toContain(html);
  });

  it("names who a reply reaches, also when the message it answers can't be read", () => {
    const p = place();
    const cards = p.start();
    p.ask(cards, { review: { ...REVIEW, to: [], reply: true, toEveryone: true, inReplyTo: "Lunch · ana@example.com" } });
    p.ask(cards, { review: { ...REVIEW, to: [], reply: true }, call: call("Another") });
    expect(p.card().subtitle).toMatch(/^In reply to Lunch · ana@example\.com\nTo everyone in that conversation\n/);
    expect(p.card(1).subtitle).toMatch(/^To the sender of the message it answers\n/);
  });

  it("says why nothing was sent in the words of the app's card", () => {
    expect(emailProblemText({ kind: "failed", reason: "It is down." })).toBe(en["emailReview.refused"].replace("{reason}", "It is down."));
    expect(emailProblemText({ kind: "gone", what: "plan.pdf" })).toBe(en["emailReview.fileGone"].replace("{what}", "plan.pdf"));
    expect(emailProblemText({ kind: "changed", what: "plan.pdf" })).toBe(en["emailReview.changed"].replace("{what}", "plan.pdf"));
  });

  it("leaves every other card to its own answer", () => {
    const at = place(), cards = at.start();
    at.rows.push({ id: "m9", threadId: "t1", card: { title: "Run?", subtitle: "", options: [], requestId: "r9", tool: "Bash" } });
    expect(cards.answer({ threadId: "t1", requestId: "r9", behavior: "allow" })).toBeNull();
  });
});
