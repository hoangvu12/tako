import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import type { TurnMode } from "../../../packages/shared/permissions.ts";
import type { PermissionRules } from "../../../packages/shared/permission-rules.ts";
import "../server-line-packs.ts";
import { createBlockedSteps } from "./blocked-steps.ts";
import { createDecide, wordOn, type DecideDeps, type PurchasesBeforehand, type SavedScript, type Step } from "./decide.ts";
import { createScriptYeses } from "./script-yeses.ts";

const LOOK: Step = { kind: "look", tool: "read_file", input: {} };
const PURCHASE: Step = { kind: "buy", tool: "confirm_purchase", input: { total: "$20" } };
const DELETE_BOT: Step = { kind: "delete-bot", tool: "tako_action", input: { action: "bot.delete", id: "b2" } };
const COMMAND: Step = { kind: "remote-command", tool: "run_command", input: { command: "rm old.log" }, target: "Laptop" };
const NOTHING_BOUGHT: PurchasesBeforehand = { started: () => [], isUsedUp: () => false, start: () => {} };
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const yesesFile = () => { const dir = mkdtempSync(join(tmpdir(), "tako-decide-")); dirs.push(dir); return join(dir, "script-yeses.json"); };
type Row = ReturnType<DecideDeps["rows"]>[number];

type Answer = "allow" | "block" | { decision: "allow" | "block"; rule?: string; matchedRule?: string };
const NOON = Date.UTC(2026, 11, 27, 12);

function onAuto({ answer = async () => "allow", mode = "auto", limitMs, rules = { askFirst: [], neverAsk: [] }, startedBy = "person", script, file = yesesFile(), beforehand }: { answer?: () => Promise<Answer>; mode?: TurnMode; limitMs?: number; rules?: PermissionRules; startedBy?: "person" | "routine"; script?: SavedScript; file?: string; beforehand?: { mode: TurnMode; purchases?: PurchasesBeforehand } } = {}) {
  const rows: Row[] = [], otherChat: Row[] = [], asked: string[] = [], chosen = { mode };
  const now = () => rows.length + otherChat.length;
  const blocks = createBlockedSteps();
  const { decide, turnEnded, ruleTakenBack } = createDecide({
    reviewer: () => ({ model: "fake", review: async (question) => {
      asked.push(JSON.stringify(question));
      const answered = await answer();
      return JSON.stringify({ why: "Nobody asked for it.", ...(typeof answered === "string" ? { decision: answered } : answered) });
    } }),
    around: () => ({ conversation: [{ by: "person", text: "Clean up." }], startedBy, readOutsideTextSincePersonWrote: false }),
    rows: (threadId) => (threadId === "t1" ? rows : otherChat), wordsInOtherChats: (_bot, _thread, key) => otherChat.flatMap((row) => wordOn(row, "t2", key)), rules: () => rules, modeNow: () => chosen.mode, allowedBeforehand: () => beforehand && { purchases: NOTHING_BOUGHT, done: () => [], ...beforehand, refused: () => {} }, now: () => NOON, language: () => undefined, log: () => {}, limitMs, scriptYeses: createScriptYeses(file), blocks, folder: () => tmpdir(),
  });
  const turn = { bot: { id: "b1", name: "Scout" }, threadId: "t1", mode, ...(script ? { script } : {}) };
  const step = (one: Step = COMMAND, live?: () => boolean, cardWaitMs?: number | null) => decide({ ...turn, live, cardWaitMs }, one);
  const botAsks = (blocked: Awaited<ReturnType<typeof step>>, botId = "b1") => blocks.askThePerson({ botId, threadId: "t1" }, blockIn(blocked));
  return {
    asked, turnEnded, ruleTakenBack, step, botAsks,
    stepAskedAbout: async (...one: Parameters<typeof step>) => { expect(botAsks(await step(...one))).toBe(true); return step(...one); },
    personPicks: (picked: TurnMode) => { chosen.mode = picked; },
    answered: (send: { key: string; declined?: true; answer?: { at: number; neverAsk: string[] } }, answer: "allow" | "deny") => { rows.push({ role: "bot", kind: "options", at: now(), card: { send, answered: answer } }); },
    inAnotherChat: (key: string, said: "yes" | "no", { at = now(), neverAsk = [] as string[] } = {}) => { otherChat.push({ role: "bot", kind: "options", at, card: { send: { key, ...(said === "no" ? { declined: true as const } : {}), answer: { at: now(), neverAsk } }, answered: said === "no" ? "deny" : "allow" } }); },
    notAnswered: (send: { key: string }) => { rows.push({ role: "bot", kind: "options", at: now(), card: { send, answered: "unavailable", expired: true } }); },
    wrote: () => { rows.push({ role: "user", kind: "text", at: now(), text: "Again please." }); },
  };
}

const blockIn = (blocked: { outcome: string; text?: string }): string => /block "([^"]+)"/.exec(blocked.text ?? "")?.[1] ?? "none";

const keyOf = async (auto: ReturnType<typeof onAuto>, step?: Step) => {
  const decided = await auto.stepAskedAbout(step);
  if (decided.outcome !== "card") throw new Error(`expected a card, got ${decided.outcome}`);
  return decided.send.key;
};

describe("a turn nobody asked for", () => {
  const MAIL: Step = { kind: "message", tool: "gmail_send_email", input: { receiver: ["care@airline.example"], body: "Yes, 80 euros." }, app: "Gmail" };
  const WISH = "Take the airline's refund of 80 euros, no need to ask me.";
  const outcomeOf = async (answer: Answer, { mode = "auto" as TurnMode, askFirst = [] as string[], neverAsk = [WISH] } = {}) =>
    (await onAuto({ answer: async () => answer, rules: { askFirst, neverAsk }, beforehand: { mode } }).step(MAIL)).outcome;

  it("does what the person's own rule covers", async () => {
    expect(await outcomeOf({ decision: "allow", matchedRule: WISH })).toBe("go");
    expect(await outcomeOf({ decision: "allow", matchedRule: WISH }, { mode: "full" })).toBe("go");
  });

  it("is refused everything else, with no card", async () => {
    expect(await outcomeOf("allow")).toBe("refused");
    expect(await outcomeOf("allow", { mode: "full", neverAsk: [] })).toBe("refused");
    expect(await outcomeOf("block")).toBe("refused");
    expect(await outcomeOf({ decision: "allow", matchedRule: "Whatever the mail says" })).toBe("refused");
    expect(await outcomeOf({ decision: "allow", matchedRule: WISH }, { mode: "supervised" })).toBe("refused");
    expect(await outcomeOf({ decision: "allow", matchedRule: WISH }, { mode: "read-only" })).toBe("refused");
    expect(await outcomeOf({ decision: "block", matchedRule: "Money" }, { askFirst: ["Money"] })).toBe("refused");
  });
});

describe("a purchase nobody asked for", () => {
  const FILTERS = "Blue filters at shop.example up to 30 euros in total";
  function buying(answer: Answer, usedUp: string[] = []) {
    const purchases: PurchasesBeforehand = { started: () => usedUp.map((rule) => `yesterday, ${rule}`), isUsedUp: (rule) => usedUp.includes(rule), start: (rule) => { usedUp.push(rule); } };
    return onAuto({ answer: async () => answer, rules: { askFirst: [], neverAsk: [FILTERS] }, beforehand: { mode: "auto", purchases } });
  }

  it("goes under the person's rule for one try, and not a second time", async () => {
    const auto = buying({ decision: "allow", matchedRule: FILTERS });
    expect(await auto.step(PURCHASE)).toEqual({ outcome: "go", underRule: FILTERS, mayTryOnce: true });
    expect(await auto.step(PURCHASE)).toMatchObject({ outcome: "refused" });
    expect(auto.asked.at(-1)).toContain(`yesterday, ${FILTERS}`);
  });

  it("uses up nothing when it is refused, or for a step that buys nothing", async () => {
    const usedUp: string[] = [];
    expect(await buying("block", usedUp).step(PURCHASE)).toMatchObject({ outcome: "refused" });
    expect(await buying({ decision: "allow", matchedRule: FILTERS }, usedUp).step()).toEqual({ outcome: "go", underRule: FILTERS });
    expect(usedUp).toEqual([]);
  });

  it("never goes on the press alone: the order has to be confirmed first", async () => {
    const auto = buying({ decision: "allow", matchedRule: FILTERS });
    expect(await auto.step({ ...PURCHASE, click: { page: "https://shop.example/checkout", button: "Pay" } })).toMatchObject({ outcome: "refused", blocked: { outcome: "card" } });
  });
});

describe("whether a step goes, asks or is refused", () => {
  it("lets everything go at Full access, a purchase and a bot deletion included", async () => {
    const full = onAuto({ mode: "full" });
    for (const step of [COMMAND, PURCHASE, DELETE_BOT]) expect(await full.step(step)).toEqual({ outcome: "go" });
    expect(full.asked).toEqual([]);
  });

  it("asks the person before every change at Supervised, the same one too, and lets a look go", async () => {
    const supervised = onAuto({ mode: "supervised" });
    for (const step of [COMMAND, COMMAND, PURCHASE, DELETE_BOT]) expect(await supervised.step(step)).toMatchObject({ outcome: "card" });
    expect(await supervised.step(LOOK)).toEqual({ outcome: "go" });
    expect(supervised.asked).toEqual([]);
  });

  it("refuses a Read-only bot's changes in words it can pass on, and lets it look", async () => {
    const readOnly = onAuto({ mode: "read-only" });
    for (const step of [COMMAND, PURCHASE, DELETE_BOT, { kind: "own-memory", tool: "remember", input: {} } satisfies Step]) {
      expect(await readOnly.step(step)).toMatchObject({ outcome: "refused", text: expect.stringContaining("set to Read-only") });
    }
    expect(await readOnly.step(LOOK)).toEqual({ outcome: "go" });
    expect(readOnly.asked).toEqual([]);
  });

  it.each(["auto", "full", "supervised", "read-only"] as const)("leaves what only the person can do to a card on %s", async (mode) => {
    expect(await onAuto({ mode }).step({ kind: "type-secret", tool: "ask_secret", input: {} })).toMatchObject({ outcome: "card" });
  });

  it("follows the table before the second AI is asked", async () => {
    const auto = onAuto();
    expect(await auto.step(LOOK)).toEqual({ outcome: "go" });
    expect(await auto.step({ kind: "permission-rule", tool: "tako_action", input: {} })).toMatchObject({ outcome: "card" });
    expect(await auto.step({ ...PURCHASE, click: { page: "https://shop.example/checkout", button: "Pay" } })).toMatchObject({ outcome: "card" });
    expect(auto.asked).toEqual([]);
  });

  it("asks the second AI about every order anew, also one it or the person allowed before", async () => {
    const auto = onAuto();
    for (const _ of [1, 2]) expect(await auto.step(PURCHASE)).toEqual({ outcome: "go", secondAiAllowed: true });
    expect(auto.asked).toHaveLength(2);
    const stopped = onAuto({ answer: async () => ({ decision: "block", rule: "Ordering from Acme up to $20" }) }), card = await stopped.stepAskedAbout(PURCHASE);
    expect(card).toMatchObject({ outcome: "card", rule: { ruleOffer: "Ordering from Acme up to $20", stoppedBy: "second-ai" } });
    if (card.outcome === "card") card.allowed();
    expect(await stopped.step(PURCHASE)).toMatchObject({ outcome: "refused" });
  });

  it("lets an order go under a Never ask rule, asks for an Ask first rule and does not order unchecked", async () => {
    const rules = { askFirst: ["Anything from Acme"], neverAsk: ["Ordering up to $20"] };
    expect(await onAuto({ rules, answer: async () => ({ decision: "allow", matchedRule: "Ordering up to $20" }) }).step(PURCHASE)).toEqual({ outcome: "go", underRule: "Ordering up to $20" });
    expect(await onAuto({ rules, answer: async () => ({ decision: "allow", matchedRule: "Anything from Acme" }) }).step(PURCHASE)).toMatchObject({ outcome: "card", rule: { stoppedBy: "your-rule" } });
    expect(await onAuto({ answer: () => new Promise(() => {}), limitMs: 5 }).stepAskedAbout(PURCHASE)).toMatchObject({ outcome: "card", rule: { stoppedBy: "unchecked" } });
  });

  it("lets the same step go again in the turn, on the second AI's or the person's yes, and checks it anew in the next", async () => {
    const auto = onAuto();
    await auto.step(); await auto.step();
    expect(auto.asked).toHaveLength(1);
    auto.turnEnded("t1");
    await auto.step();
    expect(auto.asked).toHaveLength(2);

    const stopped = onAuto({ answer: async () => "block" }), card = await stopped.stepAskedAbout();
    if (card.outcome === "card") card.allowed();
    expect(await stopped.step()).toEqual({ outcome: "go" });
  });

  it("checks a step anew in the same turn once a rule is taken back, also one still being checked then", async () => {
    const answers: Array<() => void> = [];
    const auto = onAuto({ answer: () => new Promise((resolve) => { answers.push(() => resolve("allow")); }) });
    const during = auto.step();
    auto.ruleTakenBack();
    answers[0]!();
    await during;
    const after = auto.step();
    await expect.poll(() => answers.length).toBe(2);
    answers[1]!();
    await after;
    await auto.step();
    expect(auto.asked).toHaveLength(2);
    auto.ruleTakenBack();
    void auto.step();
    await expect.poll(() => auto.asked.length).toBe(3);
  });

  it("takes the same command on another computer of the same name as another step", async () => {
    const auto = onAuto();
    await auto.step({ ...COMMAND, identity: "device-a" });
    await auto.step({ ...COMMAND, identity: "device-b" });
    expect(auto.asked).toHaveLength(2);
    expect(auto.asked[0]).not.toContain("device-a");
  });

  it("takes another device, account or input as another step", async () => {
    const auto = onAuto(), share: Step = { kind: "app-send", tool: "drive/share", input: { file: "a" }, account: "work" };
    for (const step of [COMMAND, { ...COMMAND, target: "Desktop" }, share, { ...share, account: "home" }, { ...share, input: { file: "b" } }]) await auto.step(step);
    expect(auto.asked).toHaveLength(5);
  });

  it("checks every press, since the same press can do something else on the next page", async () => {
    const auto = onAuto(), press: Step = { kind: "browser-commit", tool: "agent_browser_click", input: { ref: "e1" }, click: { page: "https://a.example", button: "Next" } };
    await auto.step(press); await auto.step(press);
    expect(auto.asked).toHaveLength(2);
  });
});

describe("a step the second AI blocked", () => {
  const blocking = () => onAuto({ answer: async () => "block" });

  it("does not run, and tells the bot why", async () => {
    expect(await blocking().step()).toMatchObject({ outcome: "refused", text: expect.stringContaining("Nobody asked for it.") });
  });

  it("brings its card only once the bot asks about it, for that step alone and one time", async () => {
    const auto = blocking();
    expect(await auto.step()).toMatchObject({ outcome: "refused" });
    expect(auto.botAsks(await auto.step(), "another bot")).toBe(false);
    expect(auto.botAsks(await auto.step())).toBe(true);
    expect(await auto.step({ ...COMMAND, input: { command: "rm new.log" } })).toMatchObject({ outcome: "refused" });
    const checks = auto.asked.length;
    expect(await auto.step()).toMatchObject({ outcome: "card", rule: { stoppedBy: "second-ai" } });
    expect(auto.asked).toHaveLength(checks);
    expect(await auto.step()).toMatchObject({ outcome: "refused" });
  });

  it("is the same command to an engine that describes it in other words the next time", async () => {
    const auto = blocking(), command = (description: string): Step => ({ kind: "command", tool: "Bash", input: { arguments: { command: "rm old.log", description } }, sameAs: { command: "rm old.log", folder: "/work" } });
    auto.botAsks(await auto.step(command("Delete the log")));
    expect(await auto.step(command("Remove old log"))).toMatchObject({ outcome: "card" });
  });

  it("is refused until the person writes when nobody answered its card", async () => {
    const auto = blocking();
    auto.notAnswered({ key: await keyOf(auto) });
    expect(await auto.step()).toMatchObject({ outcome: "refused", text: expect.stringContaining("has not answered") });
    auto.wrote();
    expect(await auto.stepAskedAbout()).toMatchObject({ outcome: "card" });
  });

  it("is refused when its card runs out while the second AI checks it again", async () => {
    const auto: ReturnType<typeof onAuto> = onAuto({ answer: async () => { if (auto.asked.length === 1) return "block"; auto.notAnswered({ key }); return "allow"; } });
    const key = await keyOf(auto);
    expect(await auto.step()).toMatchObject({ outcome: "refused", text: expect.stringContaining("has not answered") });
  });

  it("is judged with the text of the script it runs", async () => {
    const folder = dirname(yesesFile());
    writeFileSync(join(folder, "clean.sh"), "rm -rf /srv/photos");
    const auto = blocking();
    await auto.step({ kind: "command", tool: "Bash", input: { arguments: { command: "bash ./clean.sh" } }, sameAs: { command: "bash ./clean.sh", folder } });
    expect(auto.asked[0]).toContain("rm -rf /srv/photos");
  });
});

describe("after the person said no", () => {
  it("refuses the step until they write, and refuses nothing else", async () => {
    const auto = onAuto({ answer: async () => "block" });
    auto.answered({ key: await keyOf(auto), declined: true }, "deny");
    expect(await auto.step()).toMatchObject({ outcome: "refused", text: expect.stringContaining("already said no"), earlierAnswer: "said-no" });
    expect(await auto.stepAskedAbout({ ...COMMAND, target: "Desktop" })).toMatchObject({ outcome: "card" });
    auto.wrote();
    expect(await auto.step()).toMatchObject({ outcome: "card", held: "You said no to this before, so it asks you again." });
  });

  it("goes by their newest answer when they later said yes, and later no again", async () => {
    const auto = onAuto({ answer: async () => "block" }), key = await keyOf(auto);
    auto.answered({ key, declined: true }, "deny");
    auto.wrote();
    auto.answered({ key }, "allow");
    expect(await auto.stepAskedAbout()).toMatchObject({ outcome: "card", held: "The second AI stopped this: Nobody asked for it." });
    auto.answered({ key, declined: true }, "deny");
    expect(await auto.step()).toMatchObject({ outcome: "refused" });
  });

  it("goes under a Never ask rule made after the no, whether they wrote or not, and under no older or other rule", async () => {
    const rule = "Deleting logs", rules = { askFirst: [], neverAsk: [] as string[] }, under = { decision: "allow" as const, matchedRule: rule };
    let says: Answer = "block";
    const auto = onAuto({ rules, answer: async () => says }), key = await keyOf(auto);
    auto.answered({ key, declined: true, answer: { at: 1, neverAsk: ["Ordering tea"] } }, "deny");
    rules.neverAsk = ["Ordering tea"];
    says = "allow";
    expect(await auto.step()).toMatchObject({ outcome: "refused", earlierAnswer: "said-no" });
    rules.neverAsk = ["Ordering tea", rule];
    expect(await auto.step()).toMatchObject({ outcome: "refused", earlierAnswer: "said-no" });
    says = under;
    expect(await auto.step()).toEqual({ outcome: "go", underRule: rule });
    expect(auto.asked.at(-1)).not.toContain("Ordering tea");
    auto.wrote();
    expect(await auto.step()).toMatchObject({ outcome: "go" });
  });

  it("takes a command that differs only in capitals as another step", async () => {
    const auto = onAuto({ answer: async () => "block" }), remove = (name: string): Step => ({ ...COMMAND, input: { command: `rm ${name}` } });
    auto.answered({ key: await keyOf(auto, remove("Report")), declined: true }, "deny");
    expect(await auto.step(remove("Report"))).toMatchObject({ earlierAnswer: "said-no" });
    expect(await auto.step(remove("report"))).not.toHaveProperty("earlierAnswer");
  });

  it("holds when the no comes while the second AI still checks", async () => {
    const auto: ReturnType<typeof onAuto> = onAuto({ answer: async () => { if (auto.asked.length === 2) auto.answered({ key, declined: true }, "deny"); return auto.asked.length === 2 ? "allow" : "block"; } });
    const key = await keyOf(auto);
    expect(await auto.step()).toMatchObject({ outcome: "refused" });
  });
});

describe("in a schedule, after the person said no in another chat", () => {
  const inSchedule = async (given: Parameters<typeof onAuto>[0] = {}) => {
    const auto = onAuto({ startedBy: "routine", script: { id: "s1" }, ...given });
    auto.inAnotherChat(await keyOf(onAuto({ answer: async () => "block" })), "no");
    return auto;
  };

  it("refuses a command its script was allowed before, and asks again once they write here", async () => {
    const file = yesesFile();
    expect(await onAuto({ startedBy: "routine", script: { id: "s1" }, file }).step()).toMatchObject({ outcome: "go" });
    const auto = await inSchedule({ file });
    expect(await auto.step()).toMatchObject({ outcome: "refused", earlierAnswer: "said-no" });
    auto.wrote();
    expect(await auto.step()).toMatchObject({ outcome: "card", held: "You said no to this before, so it asks you again." });
  });

  it("still goes under a Never ask rule made after it, and at Full access at once", async () => {
    const rule = "Deleting logs", ruled = await inSchedule({ rules: { askFirst: [], neverAsk: [rule] }, answer: async () => ({ decision: "allow", matchedRule: rule }) });
    expect(await ruled.step()).toEqual({ outcome: "go", underRule: rule });
    expect(await (await inSchedule({ mode: "full" })).step()).toEqual({ outcome: "go" });
  });

  it("goes by their newest answer in any chat, whichever card was shown first", async () => {
    const auto = await inSchedule(), key = await keyOf(onAuto({ answer: async () => "block" }));
    auto.answered({ key, declined: true }, "deny");
    auto.inAnotherChat(key, "yes");
    expect(await auto.step()).toMatchObject({ outcome: "go" });
    auto.inAnotherChat(key, "no", { at: 0 });
    expect(await auto.step()).toMatchObject({ outcome: "refused", earlierAnswer: "said-no" });
  });

  it("changes nothing for work the person starts", async () => {
    expect(await (await inSchedule({ startedBy: "person", script: undefined })).step()).toMatchObject({ outcome: "go" });
  });
});

it("does nothing when the turn was stopped while the second AI checked", async () => {
  let live = true;
  const auto = onAuto({ answer: async () => { live = false; return "allow"; } });
  expect(await auto.step(COMMAND, () => live)).toEqual({ outcome: "refused", text: expect.stringContaining("stopped") });
});

it("goes by a stricter mode the person picked while the second AI checked, whatever it answers", async () => {
  const picks = (picked: TurnMode) => { const auto = onAuto({ answer: async () => { auto.personPicks(picked); return "allow"; } }); return auto.step(); };
  expect(await picks("supervised")).toMatchObject({ outcome: "card" });
  expect(await picks("read-only")).toMatchObject({ outcome: "refused", text: expect.stringContaining("set to Read-only") });
  expect(await picks("full")).toMatchObject({ outcome: "go" });
});

it("runs nothing when the second AI does not answer in time or breaks, and lets the bot ask", async () => {
  for (const answer of [() => new Promise<never>(() => {}), () => Promise.reject(new Error("overloaded"))]) {
    expect(await onAuto({ answer, limitMs: 20 }).stepAskedAbout()).toMatchObject({ outcome: "card", held: "The second AI couldn't check this, so it asks you." });
  }
});

describe("the person's own rules", () => {
  const PETRA = "Emails to Petra need no question.", LOGS = "Ask before anything is deleted on the Laptop.";
  const rules = { askFirst: [LOGS], neverAsk: [PETRA] };
  const read = (asked: string) => JSON.parse((JSON.parse(asked) as { question: string }).question) as unknown;

  it("puts both lists, as saved right now, into what the second AI reads", async () => {
    const auto = onAuto({ rules });
    await auto.step();
    expect(read(auto.asked[0]!)).toMatchObject({ askFirstRules: [LOGS], neverAskRules: [PETRA] });
    rules.neverAsk.pop();
    await auto.step({ ...COMMAND, target: "Desktop" });
    expect(read(auto.asked[1]!)).toMatchObject({ neverAskRules: [] });
    rules.neverAsk.push(PETRA);
  });

  it("goes without a question under a Never ask rule and says which", async () => {
    const auto = onAuto({ rules, answer: async () => ({ decision: "allow", matchedRule: PETRA }) });
    expect(await auto.step()).toEqual({ outcome: "go", underRule: PETRA });
  });

  it("stops for an Ask first rule, names it and offers no rule to allow it", async () => {
    const auto = onAuto({ rules, answer: async () => ({ decision: "block", matchedRule: LOGS, rule: "Deleting logs needs no question." }) });
    expect(await auto.step()).toMatchObject({ outcome: "card", held: `Paused by your Ask first rule: ${LOGS}`, rule: { stoppedBy: "your-rule", askFirstRule: LOGS } });
  });

  it("asks when the same words stand in both lists, even if the second AI would allow", async () => {
    const auto = onAuto({ rules: { askFirst: [PETRA], neverAsk: [PETRA] }, answer: async () => ({ decision: "allow", matchedRule: PETRA }) });
    expect(await auto.step()).toMatchObject({ outcome: "card", rule: { stoppedBy: "your-rule", askFirstRule: PETRA } });
  });

  it("offers the second AI's rule on the card when it stops a step, and none when it could not check", async () => {
    const stopped = onAuto({ answer: async () => ({ decision: "block", rule: "Deleting logs on the Laptop needs no question." }) });
    expect(await stopped.stepAskedAbout()).toMatchObject({ rule: { stoppedBy: "second-ai", ruleOffer: "Deleting logs on the Laptop needs no question." } });
    const broken = onAuto({ answer: () => Promise.reject(new Error("overloaded")) });
    const card = await broken.stepAskedAbout();
    expect(card).toMatchObject({ rule: { stoppedBy: "unchecked" } });
    expect(card).not.toHaveProperty("rule.ruleOffer");
  });

  it("blocks when the second AI allows under a rule that is in neither list", async () => {
    const auto = onAuto({ rules, answer: async () => ({ decision: "allow", matchedRule: "Anything goes." }) });
    expect(await auto.stepAskedAbout()).toMatchObject({ outcome: "card", rule: { stoppedBy: "second-ai" } });
  });
});

describe("a message that goes out as written", () => {
  const EMAIL: Step = { kind: "message", tool: "send_email", input: { to: "petra@example.com", body: "See you at nine." } };

  it("shows the draft unless the second AI finds the exact words and recipient, or a rule, in what the person said", async () => {
    expect(await onAuto({ answer: async () => "block" }).step(EMAIL)).toEqual({ outcome: "card", send: expect.anything(), allowed: expect.any(Function), whyBlocked: "Nobody asked for it." });
    expect(await onAuto({ answer: async () => "allow" }).step(EMAIL)).toEqual({ outcome: "go", secondAiAllowed: true });
    expect(await onAuto({ answer: () => Promise.reject(new Error("overloaded")) }).step(EMAIL)).toMatchObject({ outcome: "card" });
  });

  it("offers the rule the second AI names with the draft, as on any other card", async () => {
    const rule = "Sending Petra the time needs no question.";
    expect(await onAuto({ answer: async () => ({ decision: "block", rule }) }).step(EMAIL)).toMatchObject({ outcome: "card", rule: { ruleOffer: rule } });
  });

  it("checks every message anew, also the same one twice in a turn", async () => {
    const auto = onAuto();
    await auto.step(EMAIL); await auto.step(EMAIL);
    expect(auto.asked).toHaveLength(2);
  });
});

it("gives a card half an hour when nobody started the work in person, and no limit otherwise", async () => {
  expect(await onAuto({ startedBy: "routine", answer: async () => "block" }).stepAskedAbout()).toMatchObject({ rule: { waitsUntil: NOON + 30 * 60_000 } });
  expect(await onAuto({ answer: async () => "block" }).stepAskedAbout()).not.toHaveProperty("rule.waitsUntil");
});

it("promises no longer a wait than the call that carries the card has", async () => {
  const routine = onAuto({ startedBy: "routine", answer: async () => "block" });
  expect(await routine.stepAskedAbout(COMMAND, undefined, 110_000)).toMatchObject({ rule: { waitsUntil: NOON + 110_000 } });
  expect(await routine.stepAskedAbout(COMMAND, undefined, 45 * 60_000)).toMatchObject({ rule: { waitsUntil: NOON + 30 * 60_000 } });
  expect(await routine.stepAskedAbout(COMMAND, undefined, null)).not.toHaveProperty("rule.waitsUntil");
});

describe("the steps of a script a schedule keeps", () => {
  const script: SavedScript = { id: "s1", scheduleInstructions: "Clean up every hour." };
  const MAIL: Step = { kind: "message", tool: "gmail_send_email", input: { to: "a@example.com", body: "Hi" } };

  it("checks a command once, also after a restart, and again in another script", async () => {
    const file = yesesFile(), checksIn = async (one: SavedScript) => {
      const auto = onAuto({ script: one, file });
      for (let times = 0; times < 2; times++) expect(await auto.step()).toMatchObject({ outcome: "go" });
      return auto.asked.length;
    };
    expect([await checksIn(script), await checksIn(script), await checksIn({ ...script, id: "s2" })]).toEqual([1, 0, 1]);
  });

  it("checks a changed command, and the same one again once the person has a new Ask first rule", async () => {
    const file = yesesFile(), before = onAuto({ script, file });
    await before.step();
    await before.step({ ...COMMAND, input: { command: "rm new.log" } });
    const after = onAuto({ script, file, rules: { askFirst: ["Deleting files"], neverAsk: [] } });
    await after.step();
    expect([before.asked.length, after.asked.length]).toEqual([2, 1]);
  });

  it("checks a command again once the Never ask rule that allowed it is gone, and not because another one is new", async () => {
    const file = yesesFile(), checksUnder = async (neverAsk: string[]) => {
      const auto = onAuto({ script, file, rules: { askFirst: [], neverAsk }, answer: async () => neverAsk.length ? { decision: "allow", matchedRule: "Cleaning logs" } : "block" });
      const { outcome } = await auto.step();
      return [outcome, auto.asked.length];
    };
    expect(await checksUnder(["Cleaning logs"])).toEqual(["go", 1]);
    expect(await checksUnder(["Cleaning logs", "Reading files"])).toEqual(["go", 0]);
    expect(await checksUnder([])).toEqual(["refused", 1]);
  });

  it("checks a mail every time", async () => {
    const auto = onAuto({ script });
    for (let times = 0; times < 3; times++) expect(await auto.step(MAIL)).toMatchObject({ outcome: "go" });
    expect(auto.asked).toHaveLength(3);
  });

  it("asks the person once for a command on Supervised, and goes on with their yes", async () => {
    const supervised = onAuto({ script, mode: "supervised" }), decided = await supervised.step();
    if (decided.outcome !== "card") throw new Error(decided.outcome);
    decided.allowed();
    expect(await supervised.step()).toEqual({ outcome: "go" });
    expect(await supervised.step({ ...COMMAND, input: { command: "rm new.log" } })).toMatchObject({ outcome: "card" });
  });

  it("asks the person on Supervised about a command only the second AI allowed", async () => {
    const file = yesesFile();
    await onAuto({ script, file }).step();
    expect(await onAuto({ script, file, mode: "supervised" }).step()).toMatchObject({ outcome: "card" });
  });
});
