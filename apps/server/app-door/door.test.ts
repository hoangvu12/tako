import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { TurnMode } from "../../../packages/shared/permissions.ts";
import type { ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import type { ConnectorCall } from "../../../packages/shared/outbound.ts";
import type { AppShare } from "../../../packages/shared/wire.ts";
import type { AppRun, AppRunResult } from "../app-actions/contract.ts";
import type { AccountChoices } from "../connector-account-choice.ts";
import type { DecisionRow } from "../decision-log.ts";
import { flushDecisionLog } from "../decision-log.ts";
import { HomeOffline } from "../home/vault.ts";
import { createOutboundHold, type OutboundHoldDeps } from "../outbound-hold.ts";
import { PurchaseGate } from "../purchase-gate.ts";
import { OutboundRequestService } from "../outbound-requests.ts";
import { createBlockedSteps } from "../permissions/blocked-steps.ts";
import { createDecide } from "../permissions/decide.ts";
import { blockIn } from "../testing/blocked-step.ts";
import { createReadAndDraft } from "../read-and-draft.ts";
import type { RoutineRun } from "../routines.ts";
import { account, accountsForTests, appsForTests } from "../testing/fake-app-door.ts";
import "../server-line-packs.ts";
import { createChangeCard, createUnaskedRecord } from "./change-card.ts";
import { NAME_LOOKUP_MS } from "./named-thing.ts";
import { AppReadError, createAppDoor, type AppRequest, type DoorAnswer, type DoorBot } from "./door.ts";
import { createScriptYeses } from "../permissions/script-yeses.ts";
import { ScriptRun } from "../script-run.ts";

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    await flushDecisionLog(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

interface Card { id: string; requestId: string; held?: string; autoApplied?: boolean; title: string; subtitle: string; tool: string; appAction?: { app: string; action: string; target?: string; share?: AppShare } }
interface Setup {
  bot?: Partial<DoorBot>;
  accounts?: ConnectedAccount[];
  choices?: AccountChoices;
  full?: boolean;
  testRun?: boolean;
  language?: string;
  unattended?: { mayDraft(threadId: string, to: string | undefined): boolean; drafted?(threadId: string): void };
  answer?: (run: AppRun) => AppRunResult | Promise<AppRunResult>;
  person?: (card: Card) => "allow" | "deny" | { text: string } | null;
  level?: "auto" | "read-only";
  secondAi?: () => { decision: "allow" | "block"; why: string } | Promise<never>;
}

const EVERY = ["gmail", "googlecalendar", "googledrive", "slack", "notes", "shop", "till", "phone"].map((app) => account(`${app}-1`, app, app === "gmail" ? { identity: "me@example.com" } : {}));

function world({ bot: given, accounts: connected = EVERY, choices = { defaults: {}, bots: {} }, full = false, testRun = false, language, unattended, answer, person = () => "allow", level, secondAi }: Setup = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "app-door-"));
  dirs.push(dataDir);
  const mode: TurnMode = full ? "full" : level ?? "supervised";
  const state = { bot: { id: "b1", name: "Scout", color: "green", ...given } as DoorBot, active: true };
  const apps = appsForTests(answer), home = accountsForTests(connected);
  const checks: number[] = [], cards: Card[] = [], waiting: unknown[] = [], decisions: Omit<DecisionRow, "at">[] = [];
  const rows: { id: string; card: Card & { answered?: string } }[] = [];
  const requests = new OutboundRequestService();
  const store = {
    appendMessage: (threadId: string, message: { card: Card }) => {
      const row = { ...message, id: `m${rows.length + 1}`, at: rows.length + 1 };
      rows.push(row as never);
      cards.push({ ...message.card, id: row.id });
      const said = person(message.card);
      if (said) queueMicrotask(() => requests.resolve({ threadId, requestId: message.card.requestId, ...(typeof said === "string" ? { behavior: said } : { behavior: "allow", edits: said }) }));
      return row;
    },
    bot: () => state.bot, messagesFor: () => rows,
    patchMessage: (_thread: string, id: string, patch: object) => { Object.assign(rows.find((row) => row.id === id)!, patch); return null; },
    setTaskActivity: () => null, taskByThread: () => ({ busy: true }),
  };
  const hold = createOutboundHold({ purchases: new PurchaseGate(), emailCards: { ask: (email) => { waiting.push(email); return "It waits for the person."; } }, store: store as unknown as OutboundHoldDeps["store"], dataDir, outboundRequests: requests, holdMs: 200, notify: () => {} });
  const run = { access: "read-and-draft", threadId: "t1", checkKey: "k1" } as RoutineRun;
  const decide = (row: Omit<DecisionRow, "at">) => { decisions.push(row); };
  const fence = createReadAndDraft({
    runFor: () => unattended ? run : null, adapter: () => undefined, stale: () => false, decide, release: () => {},
    mayDraft: (_key, thread, to) => unattended?.mayDraft(thread, to) ?? false, drafted: (_key, thread) => unattended?.drafted?.(thread),
  });
  const blocks = createBlockedSteps();
  const permissions = createDecide({
    reviewer: () => ({ model: "fake", review: async () => { checks.push(1); return JSON.stringify(await secondAi?.()); } }),
    around: () => ({ conversation: [{ by: "person", text: "Tidy my notes." }], startedBy: "person", readOutsideTextSincePersonWrote: false }),
    rows: () => rows as never, wordsInOtherChats: () => [], rules: () => ({ askFirst: [], neverAsk: [] }), modeNow: () => mode, allowedBeforehand: () => undefined, language: () => language, log: decide, limitMs: 200, scriptYeses: createScriptYeses(join(dataDir, "script-yeses.json")), blocks, folder: () => dataDir,
  });
  const door = createAppDoor({
    decideStep: (bot, threadId, step) => permissions.decide({ bot, threadId, mode }, step),
    declinedStep: (bot, threadId, step) => permissions.declined({ bot, threadId, mode }, step),
    refusedBeforeInSchedule: (bot, threadId, step) => permissions.refusedBeforeInSchedule({ bot, threadId, mode }, step),
    actions: apps.actions, accounts: home.accounts, bot: () => state.bot, choices: () => choices,
    mode: () => mode, testRun: () => testRun, unattended: { ...fence, actsUnderRules: () => false, appCallDone: () => {} }, hold,
    askForChange: createChangeCard({ store: store as never, requests, holdMs: 200, language: () => language, notify: () => {}, decide, read: (read) => door.runRead(read) }), recordUnasked: createUnaskedRecord({ store: store as never, language: () => language, read: (read) => door.runRead(read) }), decide,
    files: { read: (_bot, _thread, paths) => ({ files: paths.map((ref) => ({ ref, name: ref, bytes: new Uint8Array([1]) })), attachments: paths.map((path) => ({ filename: path, path, size: 1, sha256: "" })) }) },
  });
  const turn = { botId: "b1", threadId: "t1", active: () => state.active, drafts: new Set<string>() };
  const callAsked = async (app: string, action: string, input: Record<string, unknown> = {}) => {
    const blocked = await door.run(turn, { app, action, input });
    expect(blocks.askThePerson(turn, blockIn(text(blocked)))).toBe(true);
    return door.run(turn, { app, action, input });
  };
  return {
    callAsked, blocks, door, turn, state, apps, checks, rows, home, cards, waiting, decisions, hold,
    ran: () => apps.ran.map((one) => `${one.app}/${one.action}`),
    call: (app: string, action: string, input: Record<string, unknown> = {}, extra: Partial<AppRequest> = {}) => door.run(turn, { app, action, input, ...extra }),
  };
}

const says = (decision: "allow" | "block", why: string) => () => ({ decision, why });
const CHECKED = { level: "auto" as const, secondAi: says("allow", "Fine.") };
const text = (answer: DoorAnswer) => answer.ok ? "" : answer.text;
const questions = (cards: Card[]) => cards.filter((card) => !card.autoApplied);
const RAW_GET = { method: "GET", path: "/v1/things" }, RAW_POST = { method: "POST", path: "/v1/things" };

describe("a bot's own limits", () => {
  it("runs a read and says in the decision log that it was allowed", async () => {
    const { call, cards, decisions } = world();
    expect(await call("notes", "find_note", { words: "plan" })).toMatchObject({ ok: true, output: { done: true } });
    expect(cards).toEqual([]);
    expect(decisions).toEqual([expect.objectContaining({ botId: "b1", tool: "notes/find_note", decision: "auto-approved", source: "connector-scope" })]);
  });

  it("runs nothing with connected apps switched off", async () => {
    const { call, ran, decisions } = world({ bot: { composio: false }, full: true });
    expect(text(await call("notes", "find_note"))).toContain("off for this bot");
    expect(ran()).toEqual([]);
    expect(decisions).toEqual([expect.objectContaining({ decision: "auto-denied", rule: "apps-off" })]);
  });

  it("keeps an app out that its limits leave out, and only reads where it may only read", async () => {
    const { call, ran, decisions } = world({ bot: { connectorScopes: { apps: { notes: "read" } } }, full: true });
    expect(text(await call("slack", "get_channels"))).toContain("no access to Slack");
    expect(text(await call("notes", "delete_note"))).toContain("only read in Notes");
    expect(text(await call("notes", "find_or_create_note"))).toContain("only read in Notes");
    expect(await call("notes", "find_note")).toMatchObject({ ok: true });
    expect(ran()).toEqual(["notes/find_note"]);
    expect(decisions.map((row) => [row.decision, row.rule])).toEqual([["auto-denied", "scope:slack:app"], ["auto-denied", "scope:notes:write"], ["auto-denied", "scope:notes:write"], ["auto-approved", "scope:notes"]]);
  });

  it("runs only the actions on its list, compared letter by letter", async () => {
    const { call, ran } = world({ bot: { connectorTools: { notes: { tools: ["addNote"] } } }, full: true });
    expect(text(await call("notes", "find_note"))).toContain("may not use");
    expect(text(await call("notes", "addnote"))).toContain("no action");
    expect(text(await call("slack", "get_channels"))).toContain("no access to Slack");
    expect(await call("notes", "addNote")).toMatchObject({ ok: true });
    expect(ran()).toEqual(["notes/addNote"]);
  });

  it("closes an app whose list was saved with other names, and opens nothing for it", async () => {
    const { call, ran } = world({ bot: { connectorTools: { gmail: { tools: ["GMAIL_SEND_EMAIL", "GMAIL_FETCH_EMAILS"] } } }, full: true });
    expect(await call("gmail", "gmail_search_email")).toMatchObject({ ok: false });
    expect(await call("gmail", "gmail_send_email")).toMatchObject({ ok: false });
    expect(await call("notes", "find_note")).toMatchObject({ ok: false });
    expect(ran()).toEqual([]);
  });

  it("refuses an app or action that isn't in the list", async () => {
    const { call, ran } = world({ full: true });
    expect(text(await call("nothing", "here"))).toContain('no app "nothing"');
    expect(text(await call("notes", "constructor"))).toContain("no action");
    expect(ran()).toEqual([]);
  });

  it("does not run a call whose access was taken away while it waited on its card", async () => {
    for (const taken of [{ composio: false }, { connectorScopes: { apps: { notes: "read" as const } } }, { connectorTools: { notes: { tools: ["find_note"] } } }]) {
      const { call, state, ran } = world({ person: () => { state.bot = { ...state.bot, ...taken }; return "allow"; } });
      expect(text(await call("notes", "delete_note", { id: "n1" }))).toContain("Not done");
      expect(ran()).toEqual([]);
    }
  });

  it("does not run a call whose turn ended while it waited", async () => {
    const { call, state, ran } = world({ person: () => { state.active = false; return "allow"; } });
    expect(text(await call("notes", "delete_note"))).toContain("ended");
    expect(ran()).toEqual([]);
  });
});

describe("a bot on Auto", () => {
  it("makes a change the second AI lets through without a card, and checks the same change once in a turn", async () => {
    const { call, cards, checks, ran } = world({ level: "auto", secondAi: says("allow", "They asked to tidy.") });
    for (let time = 0; time < 2; time += 1) expect(await call("notes", "addNote", { title: "Plan" })).toMatchObject({ ok: true });
    expect(cards).toEqual([]);
    expect(checks).toHaveLength(1);
    expect(ran()).toEqual(["notes/addNote", "notes/addNote"]);
  });

  it("reads without asking the second AI, and lets it decide whether an email goes out or waits as a draft", async () => {
    const mail = { receiver: ["a@example.com"], subject: "Hi", body: "Hello" };
    const drafted = world({ level: "auto", secondAi: says("block", "You gave no words for it.") });
    await drafted.call("notes", "find_note");
    expect([drafted.cards, drafted.checks]).toEqual([[], []]);
    expect(await drafted.call("gmail", "gmail_send_email", mail)).toMatchObject({ ok: false, waits: true });
    expect(drafted.waiting).toHaveLength(1);
    expect(drafted.ran()).toEqual(["notes/find_note"]);
    expect(drafted.checks).toHaveLength(1);
    const sent = world({ level: "auto", secondAi: says("allow", "You gave the words and the address.") });
    expect(await sent.call("gmail", "gmail_send_email", mail)).toMatchObject({ ok: true });
    expect([sent.waiting, questions(sent.cards), sent.ran()]).toEqual([[], [], ["gmail/gmail_send_email"]]);
  });

  it("tells the bot why a change or call to someone is blocked, shows its card once the bot asks, and does it on Allow", async () => {
    for (const [app, action] of [["notes", "delete_note"], ["phone", "makePhoneCall"]] as const) {
      const { call, callAsked, cards, ran } = world({ level: "auto", secondAi: says("block", "Nobody asked for this.") });
      expect(text(await call(app, action, { id: "n1" }))).toContain("Nobody asked for this.");
      expect([cards, ran()]).toEqual([[], []]);
      expect(await callAsked(app, action, { id: "n1" })).toMatchObject({ ok: true });
      expect(cards.map((card) => card.held)).toEqual(["The second AI stopped this: Nobody asked for this."]);
      expect(ran()).toEqual([`${app}/${action}`]);
    }
  });

  it("does nothing when the second AI is slow or breaks, and lets the bot ask the person", async () => {
    for (const secondAi of [() => new Promise<never>(() => {}), () => Promise.reject(new Error("overloaded"))]) {
      const { callAsked, cards, ran } = world({ level: "auto", secondAi, person: () => "deny" });
      expect(text(await callAsked("notes", "delete_note"))).toContain("said no");
      expect(cards.map((card) => card.held)).toEqual(["The second AI couldn't check this, so it asks you."]);
      expect(ran()).toEqual([]);
    }
  });

  it("keeps the person's no to a call when the bot tries it again in a script", async () => {
    const { door, turn, callAsked, cards, ran } = world({ level: "auto", secondAi: says("block", "Not asked for."), person: () => "deny" }), wanted = { app: "phone", action: "makePhoneCall", input: { to: "+1 555 0100" } };
    await callAsked(wanted.app, wanted.action, wanted.input);
    const script = new ScriptRun("Scout", { title: "Calls", code: "" });
    expect(text(await door.run({ ...turn, script }, wanted))).toContain("already said no");
    expect(script.heldForTheEnd).toEqual([]);
    expect(cards).toHaveLength(1);
    expect(ran()).toEqual([]);
  });

  it("keeps the person's no to a call in a script where they allowed another call of the same kind", async () => {
    const no = { app: "notes", action: "addNote", input: { title: "Secret" } }, yes = { ...no, input: { title: "Plan" } };
    const { door, turn, callAsked, blocks, ran } = world({ level: "auto", secondAi: says("block", "Not asked for."), person: (card) => JSON.stringify(card).includes("Secret") ? "deny" : "allow" });
    await callAsked(no.app, no.action, no.input);
    blocks.askThePerson(turn, blockIn(text(await door.run(turn, yes))));
    const inScript = { ...turn, script: new ScriptRun("Scout", { title: "Notes", code: "" }) };
    expect(await door.run(inScript, yes)).toMatchObject({ ok: true });
    expect(text(await door.run(inScript, no))).toContain("already said no");
    expect(ran()).toEqual(["notes/addNote"]);
  });

  it("keeps a no until the person writes again, then asks on a new card", async () => {
    const answers = ["deny", "allow"] as const;
    const { call, callAsked, cards, ran, rows } = world({ level: "auto", secondAi: says("block", "Not asked for."), person: () => answers[cards.length - 1]! });
    await callAsked("notes", "delete_note", { id: "n1" });
    expect(text(await call("notes", "delete_note", { id: "n1" }))).toContain("already said no");
    expect(cards).toHaveLength(1);
    rows.push({ id: "said", at: rows.length + 1, role: "user", kind: "text", text: "Go on then." } as never);
    expect(await call("notes", "delete_note", { id: "n1" })).toMatchObject({ ok: true });
    expect(cards[1]!.held).toBe("You said no to this before, so it asks you again.");
    expect(ran()).toEqual(["notes/delete_note"]);
  });
});

describe("a Read-only bot", () => {
  it("is refused a delete, a change and a mail in a script at once, with nothing left to approve at the end", async () => {
    const { door, turn, cards, ran, waiting } = world({ level: "read-only" });
    const script = new ScriptRun("Scout", { title: "Changes", code: "" });
    const inScript = { ...turn, script };
    for (const wanted of [
      { app: "notes", action: "delete_note", input: { id: "n1" } },
      { app: "notes", action: "addNote", input: { title: "Launch plan" } },
      { app: "gmail", action: "gmail_send_email", input: { to: "a@example.com", subject: "Hi", body: "Hello" } },
    ]) expect(text(await door.run(inScript, wanted))).toContain("this bot is set to Read-only");
    expect(script.heldForTheEnd).toEqual([]);
    expect(cards).toEqual([]);
    expect(waiting).toEqual([]);
    expect(ran()).toEqual([]);
  });

  it("is refused a change in a script that already has the person's yes for that kind of change", async () => {
    const { door, turn, ran } = world({ level: "read-only" });
    const script = Object.assign(new ScriptRun("Scout", { title: "Changes", code: "" }), { hasAnswerFor: () => true });
    expect(text(await door.run({ ...turn, script }, { app: "notes", action: "addNote", input: { title: "Launch plan" } }))).toContain("this bot is set to Read-only");
    expect(ran()).toEqual([]);
  });
});

describe("what waits for the person", () => {
  it("below Full access a change and a delete wait, a read does not", async () => {
    const { call, cards, ran } = world();
    await call("notes", "find_note");
    expect(cards).toEqual([]);
    await call("notes", "addNote", { title: "Launch plan" });
    await call("notes", "delete_note", { id: "n1" });
    expect(cards.map((card) => card.appAction)).toEqual([{ app: "Notes", action: "Add note", target: "Launch plan" }, expect.objectContaining({ app: "Notes", action: "Delete note" })]);
    expect(ran()).toEqual(["notes/find_note", "notes/addNote", "notes/delete_note"]);
  });

  it("asks in the person's language, and says how much of a long input the card leaves out", async () => {
    const { call, cards } = world({ language: "de" });
    await call("notes", "addNote", { title: "x".repeat(3_000) });
    expect(cards[0].title).toBe("Freigabe nötig");
    expect(cards[0].subtitle).toMatch(/… \(\d+ weitere Zeichen\)$/u);
  });

  it("a no and no answer both mean the change did not happen", async () => {
    const no = world({ person: () => "deny" });
    expect(text(await no.call("notes", "delete_note"))).toContain("said no");
    const nobody = world({ person: () => null });
    expect(text(await nobody.call("notes", "delete_note"))).toContain("nobody answered");
    expect(nobody.rows[0]!.card).toMatchObject({ answered: "unavailable", expired: true });
    expect(no.rows[0]!.card).not.toHaveProperty("expired");
    expect([...no.ran(), ...nobody.ran()]).toEqual([]);
  });

  it("a change the person allowed says on its card whether the app did it", async () => {
    const done = world();
    expect(await done.call("notes", "delete_note", { id: "n1" })).toMatchObject({ ok: true });
    expect(done.rows[0]!.card).toMatchObject({ sendResult: { state: "sent" } });
    const refused = world({ answer: () => ({ ok: false, why: "not-allowed", message: "no", status: 403 }) });
    expect(await refused.call("notes", "delete_note", { id: "n1" })).toMatchObject({ ok: false });
    expect(refused.rows[0]!.card).toMatchObject({ sendResult: { state: "failed" } });
  });

  it("at Full access a change runs, a delete leaves an answered record of itself in the chat, and a raw call runs unasked too", async () => {
    const { call, cards, ran } = world({ full: true, person: () => "deny" });
    expect(await call("notes", "addNote")).toMatchObject({ ok: true });
    expect(await call("notes", "custom_api_call", RAW_GET)).toMatchObject({ ok: true });
    expect(cards).toEqual([]);
    expect(await call("notes", "delete_note", { id: "n1" })).toMatchObject({ ok: true });
    expect(cards.splice(0)).toEqual([expect.objectContaining({ tool: "notes/delete_note", actionKind: "app-delete", appAction: expect.objectContaining({ app: "Notes" }), subtitle: expect.stringContaining("n1"), options: [], answered: "allow", autoApplied: true, sendResult: { state: "sent" } })]);
    expect(await call("notes", "custom_api_call", RAW_POST)).toMatchObject({ ok: true });
    expect(await call("notes", "custom_api_call", { path: "/v1/things" })).toMatchObject({ ok: true });
    expect(cards.filter((card) => !card.autoApplied)).toEqual([]);
    expect(ran()).toEqual(["notes/addNote", "notes/custom_api_call", "notes/delete_note", "notes/custom_api_call", "notes/custom_api_call"]);
  });

  it("a raw GET asks below Full access; one that sends asks as a send there, and at Full access every raw call goes", async () => {
    const asks = world({ person: () => "deny" });
    expect(await asks.call("notes", "custom_api_call", RAW_GET)).toMatchObject({ ok: false });
    expect(asks.cards).toHaveLength(1);
    const sends = [["slack", "/chat.postMessage"], ["phone", "/sendMessage"], ["phone", "/sendmessage?to=1"], ["phone", "/repl%79"], ["phone", "/v1/get/42/reply"]] as const;
    for (const [app, path] of sends) {
      const below = world({ person: () => "deny" });
      expect(await below.call(app, "custom_api_call", { method: "GET", path }), path).toMatchObject({ ok: false });
      expect(below.cards.map((card) => card.title), path).toEqual(["Send on your behalf?"]);
      expect(below.ran(), path).toEqual([]);
      const full = world({ full: true, person: () => "deny" });
      expect(await full.call(app, "custom_api_call", { method: "GET", path }), path).toMatchObject({ ok: true });
      expect(questions(full.cards), path).toEqual([]);
    }
    const reads = world({ full: true });
    for (const path of ["/v1/posts/7/comments", "/v3/senders", "/v1/things?q=send+message"]) expect(await reads.call("notes", "custom_api_call", { method: "GET", path }), path).toMatchObject({ ok: true });
    expect(reads.cards).toEqual([]);
    const changes = world({ full: true, person: () => "deny" });
    expect(await changes.call("slack", "custom_api_call", { method: "POST", path: "/chat.postMessage" })).toMatchObject({ ok: true });
    expect(questions(changes.cards)).toEqual([]);
  });

  it("a mail waits as a draft below Full access and goes out at Full access", async () => {
    const mail = { receiver: ["a@example.com"], subject: "Hi", body: "Hello" };
    const free = world({ full: true });
    expect(await free.call("gmail", "gmail_send_email", mail)).toMatchObject({ ok: true });
    expect([free.waiting, questions(free.cards), free.ran()]).toEqual([[], [], ["gmail/gmail_send_email"]]);
    const { call, waiting, ran } = world();
    expect(await call("gmail", "gmail_send_email", mail)).toEqual({ ok: false, waits: true, text: "It waits for the person." });
    expect(await call("gmail", "custom_api_call", { method: "POST", path: "/gmail/v1/users/me/messages/send" })).toMatchObject({ ok: false, waits: true });
    expect(waiting).toMatchObject([{ review: { from: "me@example.com", to: ["a@example.com"], subject: "Hi", body: "Hello" } }, { review: null }]);
    expect(ran()).toEqual([]);
  });

  it("a saved draft shows the text that goes out, and can't be read past the bot's limits", async () => {
    const draft = { id: "d1", message: { payload: { mimeType: "text/plain", headers: [{ name: "To", value: "a@example.com" }, { name: "Subject", value: "Plan" }], body: { data: Buffer.from("See you there").toString("base64url") } } } };
    const answer = (): AppRunResult => ({ ok: true, output: draft, files: [] });
    const { call, waiting, ran } = world({ answer });
    expect(await call("gmail", "gmail_send_draft", { draft_id: "d1" })).toMatchObject({ ok: false, waits: true });
    expect(waiting).toMatchObject([{ review: { app: "Gmail", from: "me@example.com", to: ["a@example.com"], subject: "Plan", body: "See you there", draft: true } }]);
    expect(ran()).toEqual(["gmail/gmail_get_draft"]);
    const limited = world({ answer, bot: { connectorTools: { gmail: { tools: ["gmail_send_draft"] } } } });
    await limited.call("gmail", "gmail_send_draft", { draft_id: "d1" });
    expect(limited.waiting).toMatchObject([{ review: null }]);
    expect(limited.ran()).toEqual([]);
  });

  it("the text the person changed on the card is what goes out", async () => {
    const { call, apps } = world({ person: () => ({ text: "Changed" }) });
    expect(await call("slack", "slack_post_message", { channel: "team", text: "Hello" })).toMatchObject({ ok: true });
    expect(apps.ran.map((run) => run.input)).toEqual([{ channel: "team", text: "Changed" }]);
  });

  it("a mail's card holds its files by where they are, to be read when it goes out", async () => {
    const { call, waiting } = world();
    await call("gmail", "gmail_send_email", { receiver: ["a@example.com"], subject: "Hi", body: "Hello", attachments: [{ file: { $file: "/work/a.pdf" }, name: "Plan.pdf" }] });
    expect(waiting).toMatchObject([{ files: [{ path: "/work/a.pdf" }], review: { files: [{ name: "Plan.pdf", size: 1 }] } }]);
  });

  it("a send whose name doesn't say so waits for the person too", async () => {
    const { call, cards } = world({ person: () => "deny" });
    expect(await call("phone", "makePhoneCall", { to: "+1" })).toMatchObject({ ok: false });
    expect(cards.map((card) => card.title)).toEqual(["Send on your behalf?"]);
  });

  it("a message goes out at Full access however many were sent that day, and asks below it", async () => {
    const full = world({ full: true });
    for (let sent = 0; sent < 26; sent++) expect(await full.call("slack", "send_channel_message", { text: `number ${sent}` })).toMatchObject({ ok: true });
    expect(full.ran()).toHaveLength(26);
    expect(questions(full.cards)).toEqual([]);
    const asks = world({ person: () => "deny" });
    expect(await asks.call("slack", "send_channel_message", { text: "one" })).toMatchObject({ ok: false });
    expect(asks.cards.map((card) => card.title)).toEqual(["Send on your behalf?"]);
  });

  it("a message that goes out at Full access without asking leaves an answered record of itself in the chat", async () => {
    const { call, cards } = world({ full: true });
    expect(await call("slack", "slack_post_message", { channel: "launch", text: "Kettles land Friday." })).toMatchObject({ ok: true });
    expect(cards).toEqual([expect.objectContaining({ tool: "slack/slack_post_message", actionKind: "message", subtitle: expect.stringContaining("Kettles land Friday."), options: [], answered: "allow", autoApplied: true, sendResult: { state: "sent" } })]);
  });

  it("an email that goes out at Full access leaves a record that carries the email itself", async () => {
    const { call, cards } = world({ full: true });
    expect(await call("gmail", "gmail_send_email", { receiver: ["mira@example.com"], subject: "Re: Tasting", body: "Thursday works.", body_type: "plain_text" })).toMatchObject({ ok: true });
    expect(cards).toEqual([expect.objectContaining({ answered: "allow", autoApplied: true, email: expect.objectContaining({ app: "Gmail", to: ["mira@example.com"], subject: "Re: Tasting", body: "Thursday works." }) })]);
  });

  it("the record of an email nobody was asked about says whether Full access or the second AI let it go", async () => {
    const mail = { receiver: ["mira@example.com"], subject: "Re: Tasting", body: "Thursday works.", body_type: "plain_text" };
    const full = world({ full: true });
    await full.call("gmail", "gmail_send_email", mail);
    expect(full.cards.at(-1)).toMatchObject({ autoApplied: true, notAskedBecause: "full-access" });
    const auto = world({ level: "auto", secondAi: says("allow", "You gave the words and the address.") });
    await auto.call("gmail", "gmail_send_email", mail);
    expect(auto.cards.at(-1)).toMatchObject({ autoApplied: true, notAskedBecause: "second-ai" });
  });

  it("a waiting email says which account sends only when the person has two of that app", async () => {
    const one = world();
    await one.call("gmail", "gmail_send_email", { receiver: ["mira@example.com"], subject: "Hi", body: "Thursday works." });
    expect(one.waiting[0]).toMatchObject({ review: expect.not.objectContaining({ appHasSeveralAccounts: true }) });
    const two = world({ accounts: [...EVERY, account("gmail-2", "gmail", { identity: "work@example.com" })], choices: { defaults: { gmail: "gmail-1" }, bots: {} } });
    await two.call("gmail", "gmail_send_email", { receiver: ["mira@example.com"], subject: "Hi", body: "Thursday works." });
    expect(two.waiting[0]).toMatchObject({ review: { appHasSeveralAccounts: true } });
  });

  it("a sharing card names the file, read through the same app, and who gets access", async () => {
    const named = (run: AppRun): AppRunResult => ({ ok: true, output: run.action === "drive_get_file" ? { id: run.input.file_id, name: "Supplier prices 2027" } : { done: true }, files: [] });
    const open = world({ answer: named });
    expect(await open.call("googledrive", "drive_set_public_access", { file_id: "f-1", role: "reader" })).toMatchObject({ ok: true });
    expect(open.cards[0]!.appAction).toEqual({ app: "Google Drive", action: "Set public access", target: "Supplier prices 2027", share: { anyoneWithLink: true } });
    expect(open.ran()).toEqual(["googledrive/drive_get_file", "googledrive/drive_set_public_access"]);

    const one = world({ answer: named });
    await one.call("googledrive", "drive_share_file", { file_id: "f-1", user_email: "dana@example.com", role: "reader" });
    expect(one.cards[0]!.appAction).toMatchObject({ target: "Supplier prices 2027", share: { withPerson: "dana@example.com" } });

    const trash = world({ answer: named });
    await trash.call("googledrive", "drive_trash_file", { file_id: "f-1" });
    expect(trash.cards[0]!.appAction).toEqual({ app: "Google Drive", action: "Trash file", target: "Supplier prices 2027" });
  });

  it("a card shows the id, and still asks, when the app does not give the name in time", async () => {
    const refuses = world({ answer: (run): AppRunResult => run.action === "drive_get_file" ? { ok: false, why: "not-allowed", message: "no", status: 500 } : { ok: true, output: {}, files: [] } });
    expect(await refuses.call("googledrive", "drive_set_public_access", { file_id: "f-1", role: "reader" })).toMatchObject({ ok: true });
    expect(refuses.cards[0]!.appAction).toMatchObject({ target: "f-1", share: { anyoneWithLink: true } });

    vi.useFakeTimers();
    try {
      const slow = world({ answer: (run) => run.action === "drive_get_file" ? new Promise<never>(() => {}) : { ok: true, output: {}, files: [] } });
      const asked = slow.call("googledrive", "drive_set_public_access", { file_id: "f-1", role: "reader" });
      await vi.advanceTimersByTimeAsync(NAME_LOOKUP_MS);
      expect(slow.cards[0]!.appAction).toMatchObject({ target: "f-1" });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await asked).toMatchObject({ ok: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it("a message the person said no to is refused the second time without asking", async () => {
    const { call, cards } = world({ person: () => "deny" });
    await call("slack", "send_channel_message", { text: "one" });
    expect(text(await call("slack", "send_channel_message", { text: "one" }))).toContain("already said no");
    expect(cards).toHaveLength(1);
  });

  it("a meeting with other people on it is a send", async () => {
    const { call, cards } = world({ person: () => "deny" });
    expect(await call("googlecalendar", "google_calendar_create_event", { title: "Lunch", attendees: ["a@example.com"] })).toMatchObject({ ok: false });
    expect(await call("googlecalendar", "google_calendar_create_event", { title: "Lunch" })).toMatchObject({ ok: false });
    expect(cards.map((card) => card.title === "Send on your behalf?")).toEqual([true, false]);
  });

  it("below Full access a purchase needs its confirmed summary, and a yes to something else is not one; at Full access it runs", async () => {
    const full = world({ full: true });
    expect(await full.call("shop", "create_payment", { amount: 5 })).toMatchObject({ ok: true });
    expect(full.ran()).toEqual(["shop/create_payment"]);
    const { call, hold, state, cards, ran } = world(CHECKED);
    expect(text(await call("shop", "create_payment", { amount: 5 }))).toContain("Call confirm_purchase with the order summary");
    expect(cards).toEqual([]);
    await hold.confirmPurchase({ bot: state.bot, threadId: "t1", browserSession: "s1", summary: { merchant: "Shop", items: [{ name: "Tea", quantity: 1 }], total: "$5" }, mode: "auto", active: () => true, decide: async () => ({ outcome: "go", secondAiAllowed: true }) });
    expect(await call("shop", "create_payment", { amount: 5 })).toMatchObject({ ok: true });
    expect(await call("shop", "create_payment", { amount: 5 })).toMatchObject({ ok: false });
    expect(ran()).toEqual(["shop/create_payment"]);
  });

  it("a schedule's script does not use up the purchase the person confirmed in the chat", async () => {
    const { door, turn, call, hold, state, ran } = world(CHECKED);
    await hold.confirmPurchase({ bot: state.bot, threadId: "t1", browserSession: "s1", summary: { merchant: "Shop", items: [{ name: "Shoes", quantity: 1 }], total: "$90" }, mode: "auto", active: () => true, decide: async () => ({ outcome: "go", secondAiAllowed: true }) });
    const script = new ScriptRun("Scout", { title: "Milk", code: "" }, { saved: { id: "s1", scheduleInstructions: "Order milk." } });
    expect(text(await door.run({ ...turn, script }, { app: "shop", action: "create_payment", input: { amount: 5 } }))).toContain("needs the person's yes");
    expect(ran()).toEqual([]);
    expect(await call("shop", "create_payment", { amount: 90 })).toMatchObject({ ok: true });
  });
});

describe("raw calls", () => {
  it.each([{ connectorScopes: { apps: { notes: "write" as const } } }, { connectorTools: { notes: { tools: "*" as const } } }])("are refused for a bot with limits, reads too: %j", async (bot) => {
    const { call, ran } = world({ bot, full: true });
    expect(text(await call("notes", "custom_api_call", RAW_GET))).toContain("can't be checked");
    expect(ran()).toEqual([]);
  });

  it.each(["shop", "till"])("only read in an app that takes payments, by its kind or by what its actions do: %s", async (shop) => {
    const { call, ran } = world({ full: true });
    expect(await call(shop, "custom_api_call", RAW_GET)).toMatchObject({ ok: true });
    expect(text(await call(shop, "custom_api_call", RAW_POST))).toContain("takes payments");
    expect(ran()).toEqual([`${shop}/custom_api_call`]);
  });
});

describe("runs nobody watches", () => {
  it("a test run reads and changes nothing", async () => {
    const { call, cards, ran } = world({ testRun: true, full: true });
    await call("notes", "find_note");
    for (const [app, action, input] of [["notes", "addNote", {}], ["notes", "delete_note", {}], ["slack", "send_channel_message", {}], ["notes", "custom_api_call", RAW_POST], ["notes", "custom_api_call", RAW_GET]] as const) {
      expect(text(await call(app, action, input))).toContain("test run");
    }
    expect(ran()).toEqual(["notes/find_note"]);
    expect(cards).toEqual([]);
  });

  it("an unattended run reads mail and calendar and writes one reply draft to the sender, nothing else", async () => {
    const drafts = { mayDraft: (thread: string, to: string | undefined) => thread === "t-ada" && to === "ada@example.com" };
    const { call, ran, cards } = world({ unattended: drafts, person: () => null });
    const reply = { thread_id: "t-ada", receiver: ["ada@example.com"], subject: "Re: Hi", body: "Hello", body_type: "plain_text" };
    expect(await call("gmail", "gmail_get_thread", { thread_id: "t-ada" })).toMatchObject({ ok: true });
    expect(await call("googlecalendar", "google_calendar_list_events")).toMatchObject({ ok: true });
    for (const wrong of [{ ...reply, thread_id: "t-other" }, { ...reply, receiver: ["eve@example.com"] }, { ...reply, receiver: ["ada@example.com", "eve@example.com"] }, { ...reply, receiver: "ada@example.com, eve@example.com" }, { ...reply, bcc: ["eve@example.com"] }, { ...reply, somethingNew: "eve@example.com" }]) {
      expect(await call("gmail", "gmail_create_draft", wrong)).toMatchObject({ ok: false });
    }
    for (const [app, action] of [["slack", "get_channels"], ["notes", "find_note"], ["gmail", "gmail_send_email"], ["gmail", "gmail_add_label"], ["googlecalendar", "google_calendar_create_event"]] as const) {
      expect(await call(app, action)).toMatchObject({ ok: false });
    }
    expect(await call("gmail", "gmail_create_draft", reply)).toMatchObject({ ok: true });
    expect(ran()).toEqual(["gmail/gmail_get_thread", "googlecalendar/google_calendar_list_events", "gmail/gmail_create_draft"]);
    expect(cards).toEqual([]);
  });

  it("an unattended run drafts one reply per thread across its turns, and a draft that never started doesn't count", async () => {
    const drafted = new Set<string>();
    const { door, turn, home, ran } = world({ unattended: { mayDraft: (thread) => !drafted.has(thread), drafted: (thread) => { drafted.add(thread); } } });
    const draftInNewTurn = async () => (await door.run({ ...turn, drafts: new Set() }, { app: "gmail", action: "gmail_create_draft", input: { thread_id: "t-ada", receiver: ["ada@example.com"], body: "Hello" } })).ok;
    home.set([account("gmail-1", "gmail", { needsReconnect: true })]);
    expect(await draftInNewTurn()).toBe(false);
    home.set(EVERY);
    expect((await Promise.all([draftInNewTurn(), draftInNewTurn()])).sort()).toEqual([false, true]);
    expect(await draftInNewTurn()).toBe(false);
    expect(ran()).toEqual(["gmail/gmail_create_draft"]);
  });
});

it("looks nothing up in an account while reading about an action in a run nobody watches", async () => {
  const { door, turn } = world({ unattended: { mayDraft: () => false } });
  expect(await door.choices(turn, { app: "slack", action: "send_channel_message" }, "channel")).toBe("This bot may not look that up.");
});

describe("Gmail drafts", () => {
  it("a thread gets one draft per request, also when the first attempt's end is unknown", async () => {
    const { call, ran } = world({ full: true, answer: () => ({ ok: false, why: "unknown", message: "timed out" }) });
    await call("gmail", "gmail_create_draft", { thread_id: "t1" });
    expect(text(await call("gmail", "gmail_create_draft", { thread_id: "t1" }))).toContain("already created or attempted");
    await call("gmail", "gmail_create_draft", { thread_id: "t2" });
    expect(ran()).toHaveLength(2);
  });

  it("a send that would save a draft leads to the action that names its thread", async () => {
    const { call, ran } = world({ full: true });
    expect(text(await call("gmail", "gmail_send_email", { draft: true, in_reply_to: "m1" }))).toContain("gmail_create_draft");
    expect(ran()).toEqual([]);
  });
});

describe("which account", () => {
  const two = [account("work", "gmail", { identity: "work@example.com" }), account("home", "gmail", { identity: "home@example.com" })];
  const used = async (setup: Setup, wanted?: string) => {
    const { call, apps } = world({ accounts: two, ...setup });
    const answer = await call("gmail", "gmail_search_email", {}, { account: wanted });
    return answer.ok ? String(apps.ran[0]!.access.token).split("-")[0] : answer.text;
  };

  it("uses the one the bot names, else its own, else the app's default, else the only one", async () => {
    const choices = { defaults: { gmail: "home" }, bots: { b1: { gmail: "work" } } };
    expect(await used({ choices }, "home@example.com")).toBe("home");
    expect(await used({ choices })).toBe("work");
    expect(await used({ choices: { defaults: { gmail: "home" }, bots: {} } })).toBe("home");
    expect(await used({ accounts: [two[0]!] })).toBe("work");
  });

  it("asks when several fit and nobody picked", async () => {
    expect(await used({})).toMatch(/Several Gmail accounts.*work@example.com.*home@example.com.*Ask the person/);
    expect(await used({}, "nobody@example.com")).toContain("No Gmail account is called");
  });

  it("never swaps a bot's own pick that is gone for another account, and lets an old default go", async () => {
    expect(await used({ accounts: [two[1]!], choices: { defaults: { gmail: "home" }, bots: { b1: { gmail: "ca_old" } } } })).toContain("isn't connected any more");
    expect(await used({ accounts: [two[1]!], choices: { defaults: { gmail: "ca_old" }, bots: {} } })).toBe("home");
    expect(await used({ accounts: [two[1]!], choices: { defaults: {}, bots: { b1: { gmail: "mcp-gmail" } } } })).toContain("own connection");
  });
});

describe("an app that needs no sign-in", () => {
  it("runs with no account and with Home offline, under the same rules as any app", async () => {
    const offline = world({ accounts: [] });
    offline.home.accounts.list = async () => { throw new HomeOffline(); };
    expect(await offline.call("headlines", "get_headlines")).toMatchObject({ ok: true });
    expect(offline.cards).toEqual([]);
    expect(await offline.call("headlines", "post_headline")).toMatchObject({ ok: true });
    expect(offline.cards).toHaveLength(1);
    expect(await offline.door.choices(offline.turn, { app: "headlines", action: "get_headlines" }, "topic")).toEqual([{ label: "General", value: "C1" }]);
    const limited = world({ accounts: [], bot: { connectorScopes: { apps: { headlines: "read" } } } });
    expect(text(await limited.call("headlines", "post_headline"))).toContain("may only read");
    const testing = world({ accounts: [], testRun: true });
    expect(text(await testing.call("headlines", "post_headline"))).toContain("test run");
    expect([...limited.ran(), ...testing.ran()]).toEqual([]);
  });

  it("isn't tried again or called signed out when the app says no", async () => {
    const { call, ran } = world({ accounts: [], answer: () => ({ ok: false, why: "signed-out", message: "Unauthorized", status: 401 }) });
    expect(await call("headlines", "get_headlines")).toEqual({ ok: false, text: "Headlines said: Unauthorized (HTTP 401)\nTako uses Headlines without a sign-in, so the same call fails again." });
    expect(ran()).toEqual(["headlines/get_headlines"]);
  });
});

describe("a sign-in the app turns down", () => {
  const refuseFirst = (times: number) => { let left = times; return (): AppRunResult => left-- > 0 ? { ok: false, why: "signed-out", message: "expired", status: 401 } : { ok: true, output: "fine", files: [] }; };

  it("is renewed, and a read runs again with the new one", async () => {
    const { call, apps, home } = world({ answer: refuseFirst(1) });
    expect(await call("notes", "find_note")).toMatchObject({ ok: true, output: "fine" });
    expect(home.renewed).toEqual(["notes-1"]);
    expect(apps.ran.map((one) => one.access.token)).toEqual(["notes-1-0", "notes-1-1"]);
  });

  it("a change isn't made a second time by itself", async () => {
    const { call, ran, home } = world({ full: true, answer: refuseFirst(1) });
    expect(text(await call("notes", "delete_note"))).toContain("Check whether the change happened");
    expect(ran()).toHaveLength(1);
    expect(home.renewed).toEqual(["notes-1"]);
  });

  it("asks for a reconnect when the account can't be renewed", async () => {
    const gone = [account("notes-1", "notes", { needsReconnect: true })];
    const { call, ran } = world({ accounts: gone });
    expect(await call("notes", "find_note")).toMatchObject({ ok: false, app: { id: "notes" }, reconnect: { account: { id: "notes-1" } } });
    expect(ran()).toEqual([]);
    for (const action of ["find_note", "addNote"]) {
      const later = world({ full: true, answer: () => { later.home.set(gone); return { ok: false, why: "signed-out", message: "expired" }; } });
      expect(await later.call("notes", action), action).toMatchObject({ ok: false, reconnect: { account: { id: "notes-1" } } });
    }
  });
});

describe("a mail sent after its card, without a turn", () => {
  const call: ConnectorCall = {
    slug: "gmail/gmail_send_email", arguments: { receiver: ["a@example.com"], subject: "Hi", body: "Hello", attachments: [{ file: { $file: "/files/a.pdf" } }] },
    app: { id: "gmail", action: "gmail_send_email", label: "gmail send email", effect: "write", account: "gmail-1", connectedAt: 1, version: "1.0.0" },
  };
  const files = [{ name: "a.pdf", bytes: new Uint8Array([7]) }];
  const send = (given: ReturnType<typeof world>, over: Partial<NonNullable<ConnectorCall["app"]>> = {}) => given.door.runApproved({ botId: "b1", threadId: "t1", call: { ...call, app: { ...call.app!, ...over } }, files });

  it("goes out once with the card's text and the given bytes, and asks nobody again", async () => {
    const given = world({ answer: () => ({ ok: true, output: { data: { id: "msg-1" } }, files: [] }) });
    expect(await send(given)).toEqual({ outcome: "sent", messageId: "msg-1" });
    expect(given.apps.ran).toEqual([expect.objectContaining({ input: call.arguments, files: [{ ref: "/files/a.pdf", ...files[0] }] })]);
    expect(given.cards).toEqual([]);
  });

  it("is certain nothing went out when the bot lost its access or the account is gone", async () => {
    for (const setup of [{ bot: { composio: false } }, { bot: { connectorScopes: { apps: { gmail: "read" as const } } } }, { bot: { connectorTools: { gmail: { tools: ["gmail_search_email"] } } } }, { accounts: [] }]) {
      const given = world(setup);
      expect(await send(given)).toMatchObject({ outcome: "failed" });
      expect(given.ran()).toEqual([]);
    }
  });

  it("is changed when another sign-in or another package stands behind the card", async () => {
    const given = world();
    expect(await send(given, { connectedAt: 2 })).toMatchObject({ outcome: "changed" });
    expect(await send(given, { version: "0.9.0" })).toMatchObject({ outcome: "changed" });
    expect(given.ran()).toEqual([]);
  });

  it("can be asked again for the account and package as they are now, not for an account that is gone", async () => {
    const given = world(), old = { ...call, app: { ...call.app!, connectedAt: 2, version: "0.9.0" } };
    const again = await given.door.withAccountNow(old);
    expect(again).toMatchObject({ arguments: call.arguments, app: { account: "gmail-1", connectedAt: 1, version: "1.0.0", from: "me@example.com" } });
    expect(await given.door.runApproved({ botId: "b1", threadId: "t1", call: again!, files })).toMatchObject({ outcome: "sent" });
    expect(await world({ accounts: [] }).door.withAccountNow(old)).toBeNull();
  });

  it("is unknown after the start, whatever went wrong, and never tried again", async () => {
    for (const answer of [(): AppRunResult => ({ ok: false, why: "unknown", message: "timed out" }), (): AppRunResult => { throw new Error("process killed"); }]) {
      const given = world({ answer });
      expect(await send(given)).toMatchObject({ outcome: "unknown" });
      expect(given.ran()).toHaveLength(1);
    }
  });

  it("failed when the app can't have sent it: nothing started, input nobody took, or a plain no", async () => {
    for (const answer of [{ why: "not-started" }, { why: "wrong-input" }, { why: "wrong-input", status: 400 }, { why: "not-allowed", status: 403 }, { why: "signed-out", status: 401 }] as const) {
      expect(await send(world({ answer: () => ({ ok: false, message: "no", ...answer }) }))).toMatchObject({ outcome: "failed" });
    }
    for (const status of [408, 409, 500]) expect(await send(world({ answer: () => ({ ok: false, why: "unknown", message: "no", status }) }))).toMatchObject({ outcome: "unknown" });
  });
});

describe("a read by Tako itself for a bot", () => {
  const read = (given: ReturnType<typeof world>, action = "gmail_get_draft", app = "gmail") => given.door.runRead({ botId: "b1", app, account: `${app}-1`, action, input: { draft_id: "d1" } });

  it("answers with the app's data, within the bot's limits, and never changes anything", async () => {
    expect(await read(world({ answer: () => ({ ok: true, output: { subject: "Hi" }, files: [] }) }))).toEqual({ subject: "Hi" });
    const given = world();
    await expect(read(given, "gmail_send_email")).rejects.toMatchObject({ why: "refused" });
    await expect(read(given, "custom_api_call")).rejects.toMatchObject({ why: "refused" });
    const limited = world({ bot: { connectorScopes: { apps: { notes: "write" } } } });
    await expect(read(limited)).rejects.toMatchObject({ why: "refused" });
    expect([...given.ran(), ...limited.ran()]).toEqual([]);
  });

  it("gets a path for a bot that may run the reading action, only ever with GET, within the same limits", async () => {
    const get = (given: ReturnType<typeof world>, path: unknown, action = "gmail_search_email", app = "gmail") => given.door.runRead({ botId: "b1", app, account: `${app}-1`, action, get: path as string });
    const runs: AppRun[] = [];
    const given = world({ bot: { connectorTools: { gmail: { tools: ["gmail_search_email"] } } }, answer: (run) => { runs.push(run); return { ok: true, output: { body: {} }, files: [] }; } });
    expect(await get(given, "/users/me/messages?method=DELETE")).toEqual({ body: {} });
    await get(given, { path: "/users/me/messages/1", method: "DELETE" });
    expect(runs.map((run) => [run.action, run.input.method])).toEqual([["custom_api_call", "GET"], ["custom_api_call", "GET"]]);
    await expect(get(given, "/users/me/threads/1", "gmail_get_thread")).rejects.toMatchObject({ why: "refused" });
    await expect(get(given, "/users/me/messages/1", "gmail_send_email")).rejects.toMatchObject({ why: "refused" });
    expect(runs).toHaveLength(2);
    await expect(get(world({ answer: () => ({ ok: false, why: "wrong-input", message: "Not found", status: 404 }) }), "/users/me/messages/1")).rejects.toMatchObject({ why: "failed", status: 404 });
  });

  it("says whether the account or the Home device is what's missing", async () => {
    await expect(read(world({ accounts: [] }))).rejects.toMatchObject({ why: "signed-out" });
    const offline = world();
    offline.home.accounts.list = () => Promise.reject(new HomeOffline());
    await expect(read(offline)).rejects.toMatchObject({ why: "home-offline" });
    await expect(read(offline)).rejects.toBeInstanceOf(AppReadError);
    expect(text(await offline.call("notes", "find_note"))).toContain("Not done");
  });
});
