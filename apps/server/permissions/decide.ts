import { createHash } from "node:crypto";

import { ACTION_KINDS, KINDS_A_READ_ONLY_BOT_MAY_DO, type ActionKind } from "../../../packages/shared/action-kinds.ts";
import { answerOn, asksAbout, sendKey, writtenByPerson, type CardAnswer, type SendDecline, type SendRow } from "../../../packages/shared/declined-sends.ts";
import { ruleIn, type CardRuleField, type PermissionRules } from "../../../packages/shared/permission-rules.ts";
import { stricterMode, type TurnMode } from "../../../packages/shared/permissions.ts";
import { READ_ONLY_STEP } from "../ask-first.ts";
import type { DecisionRow } from "../decision-log.ts";
import { serverLine } from "../server-lines.ts";
import type { PermissionReviewer } from "../side-jobs.ts";
import type { PermissionCheck } from "./check-question.ts";
import { checkStep } from "./checker.ts";
import { blockNote, NOT_ANSWERED_STEP } from "./block-note.ts";
import type { BlockedSteps } from "./blocked-steps.ts";
import { filesNamedIn } from "./named-files.ts";
import type { ScriptYeses, Yeses } from "./script-yeses.ts";

export interface SavedScript {
  id: string;
  scheduleInstructions?: string;
}

export interface DecidingTurn {
  bot: { id: string; name: string };
  threadId: string;
  generation?: string;
  handoffId?: string;
  mode: TurnMode;
  live?(): boolean;
  script?: SavedScript;
  /** How long the call that carries a card really waits for the person; null when the card waits until it is answered. */
  cardWaitMs?: number | null;
}

export interface Step {
  kind: ActionKind;
  tool: string;
  input: unknown;
  app?: string;
  target?: string;
  account?: string;
  /** What the ids in the input stand for, looked up in the app. */
  reaches?: unknown;
  identity?: unknown;
  sameAs?: { command: string; folder: string };
  asked?: { requestId: string; summary: string };
  click?: { page: string; button: string };
  belongsToBot?: string;
  mayBePaidAlready?: boolean;
  yesCovers?: string;
}

export interface StepCard {
  outcome: "card";
  held?: string;
  rule?: StoppedRule;
  send: { key: string };
  allowed(): void;
  logged?: true;
  whyBlocked?: string;
}

export type StoppedRule = Pick<CardRuleField, "stoppedBy" | "askFirstRule" | "ruleOffer" | "waitsUntil">;
export const botAskedFor = ({ rule }: StepCard): boolean => rule?.stoppedBy === "second-ai" || rule?.stoppedBy === "unchecked";
export type EarlierAnswer = "said-no" | "not-answered";
export interface EarlierRefusal { text: string; earlierAnswer: EarlierAnswer }
export type StepDecision = { outcome: "go"; underRule?: string; secondAiAllowed?: true; mayTryOnce?: true } | { outcome: "refused"; text: string; readOnly?: true; earlierAnswer?: EarlierAnswer; blocked?: StepCard } | StepCard;
export type Decide = (turn: DecidingTurn, step: Step) => Promise<StepDecision>;
export type AroundTheStep = Pick<PermissionCheck, "conversation" | "startedBy" | "readOutsideTextSincePersonWrote">;

export interface PurchasesBeforehand {
  started(): readonly string[];
  isUsedUp(rule: string): boolean;
  start(rule: string, step: Step): void;
}

export interface AllowedBeforehand {
  mode: TurnMode;
  purchases: PurchasesBeforehand;
  done(): readonly string[];
  refused(step: Step, why?: string): void;
}
const STAYS_WITH_THE_PERSON = "Giving a password or a code, signing something, or making an official declaration in my name. A plain answer or a yes that one of my Never ask rules covers is none of these";
const NOT_ALLOWED_BEFOREHAND = "Tako did not do this: the person did not clearly allow exactly this beforehand. Do not try another way. Prepare it, and ask them in your message or offer it as a job.";
const ONLY_THE_RULES = "Do only what one of my Never ask rules covers. An ordinary step on the way to it, like putting the thing in the cart at the shop the rule names, is covered by that rule. Give your reason in the language those rules are written in.";
const OPEN_ENDED_PURCHASE = "The last step of a purchase, booking or payment for which no Never ask rule names what it is for, the shop or who is paid, and the highest total";
const NOBODY_ASKED: AroundTheStep = { conversation: [{ by: "saved task", text: ONLY_THE_RULES }], startedBy: "routine", readOutsideTextSincePersonWrote: true };

type TimedRow = Pick<SendRow, "card"> & { at: number };

export interface PersonWord {
  threadId: string;
  at: number;
  answer: CardAnswer;
  neverAskThen?: readonly string[];
}

interface StandingAnswer extends PersonWord {
  refusal?: EarlierRefusal;
}

export interface DecideDeps {
  reviewer(botId: string): PermissionReviewer | null;
  around(turn: DecidingTurn): AroundTheStep;
  rows(threadId: string): ReadonlyArray<SendRow & { at: number }>;
  wordsInOtherChats(botId: string, threadId: string, key: string): readonly PersonWord[];
  rules(): PermissionRules;
  modeNow(turn: Pick<DecidingTurn, "bot" | "threadId">): TurnMode;
  allowedBeforehand(turn: Pick<DecidingTurn, "bot" | "threadId">): AllowedBeforehand | undefined;
  now?(): number;
  language(threadId: string): string | undefined;
  log(row: Omit<DecisionRow, "at">): void;
  scriptYeses: ScriptYeses;
  blocks: BlockedSteps;
  folder(turn: Pick<DecidingTurn, "bot" | "threadId">): string;
  limitMs?: number;
}

const DECLINED_STEP = "Tako did not do this: the person already said no to this exact step. Do not try it again or do the same thing another way; tell them it was not done, unless they ask you for it again.";

const STOPPED_STEP = "Tako did not do this: the turn was stopped.";
export const UNATTENDED_CARD_WAIT_MS = 30 * 60_000;
const CHECKED_EVERY_TIME: ReadonlySet<ActionKind> = new Set<ActionKind>(["browser-commit", "computer-commit", "message", "buy"]);

const placeOf = ({ target, account, identity, click }: Step) => ({ target, account, identity, click });
const inputOf = ({ sameAs, input }: Step) => sameAs ?? input;
export const stepKey = (step: Step): string => sendKey([{ slug: step.tool, arguments: { input: inputOf(step), ...placeOf(step) } }], { keepsCase: step.kind === "command" || step.kind === "remote-command" });

export function wordOn({ at, card }: TimedRow, threadId: string, key: string): PersonWord[] {
  const answer = answerOn(card);
  return answer && asksAbout(card?.send, key) ? [{ threadId, answer, at: card?.send?.answer?.at ?? at, neverAskThen: card?.send?.answer?.neverAsk }] : [];
}

const NO_YESES: ReadonlySet<string> = new Set();

export function createDecide(deps: DecideDeps) {
  const allowedInTurn = new Map<string, Set<string>>();

  function yesesFor({ threadId, script }: Pick<DecidingTurn, "threadId" | "script">, kind: ActionKind, askFirst: readonly string[]): Yeses {
    if (script) return kind === "remote-command" ? deps.scriptYeses.of(script.id, askFirst) : new Set<string>();
    const inTurn = allowedInTurn.get(threadId) ?? new Set<string>();
    allowedInTurn.set(threadId, inTurn);
    return inTurn;
  }

  function standingAnswer({ bot, mode, threadId }: Pick<DecidingTurn, "bot" | "mode" | "threadId">, key: string, scheduled: boolean): StandingAnswer | undefined {
    const words = [...deps.wordsInOtherChats(bot.id, threadId, key), ...deps.rows(threadId).flatMap((row) => wordOn(row, threadId, key))].sort((a, b) => a.at - b.at);
    const sinceTheirYes = words.slice(words.findLastIndex(({ answer }) => answer === "yes") + 1);
    const wroteSince = (word: PersonWord) => [threadId, word.threadId].some((id) => deps.rows(id).some((row) => row.at > word.at && writtenByPerson(row)));
    const no = sinceTheirYes.findLast((word) => word.answer === "no" && (scheduled || word.threadId === threadId));
    if (no && !wroteSince(no)) return { ...no, refusal: { text: DECLINED_STEP, earlierAnswer: "said-no" } };
    const unanswered = mode === "auto" ? sinceTheirYes.findLast((word) => word.answer === "none in time" && word.threadId === threadId) : undefined;
    return unanswered && !wroteSince(unanswered) ? { ...unanswered, refusal: { text: NOT_ANSWERED_STEP, earlierAnswer: "not-answered" } } : no;
  }

  const rulesMadeSince = ({ neverAskThen }: PersonWord): string[] => neverAskThen ? deps.rules().neverAsk.filter((rule) => !ruleIn(neverAskThen, rule)) : [];

  const rulesBeforehand = ({ purchases, done }: AllowedBeforehand, { kind }: Step): PermissionRules => {
    const { askFirst: theirs, neverAsk } = deps.rules(), askFirst = [...theirs, STAYS_WITH_THE_PERSON, OPEN_ENDED_PURCHASE];
    if (kind !== "buy") return { askFirst: [...askFirst, ...done().map((one) => `Doing once more what was done already: ${one}. The next answer in the same matter, like a yes to an offer that came after it, or this week's report, is something new`)], neverAsk };
    const again = purchases.started().map((one) => `Buying or paying a second time for the matter started already: ${one}. The bill of a new month, or a supply that is used up again, is a new matter`);
    return { askFirst: [...askFirst, ...again], neverAsk: neverAsk.filter((rule) => !purchases.isUsedUp(rule)) };
  };

  async function decideFor({ mode, live = () => true, cardWaitMs = UNATTENDED_CARD_WAIT_MS, ...turn }: DecidingTurn, step: Step, allowedBeforehand?: AllowedBeforehand): Promise<StepDecision> {
    const { asks, what } = ACTION_KINDS[step.kind];
    const { bot, threadId } = turn;
    if (asks !== "person") {
      if (mode === "full") return { outcome: "go" };
      if (mode === "read-only" && !KINDS_A_READ_ONLY_BOT_MAY_DO.has(step.kind)) {
        deps.log({ threadId, botId: bot.id, botName: bot.name, tool: step.tool, decision: "auto-denied", source: "read-only-bot" });
        return { outcome: "refused", text: READ_ONLY_STEP, readOnly: true };
      }
      if (asks === "never" || mode === "read-only") return { outcome: "go" };
    }

    const { input, target, account, reaches, click } = step, key = stepKey(step);
    const sameStep = createHash("sha256").update(JSON.stringify([step.tool, inputOf(step), placeOf(step)])).digest("hex");
    const allowedBySecondAi = (underRule = "") => JSON.stringify(["second-ai", underRule, sameStep]);
    const rules = allowedBeforehand ? rulesBeforehand(allowedBeforehand, step) : deps.rules(), allowed = allowedBeforehand ? new Set<string>() : yesesFor(turn, step.kind, rules.askFirst);
    const log = (decision: DecisionRow["decision"], rule: string, why?: string) =>
      deps.log({ threadId, botId: bot.id, botName: bot.name, tool: step.tool, decision, source: "second-ai", rule, ...step.asked, ...(why ? { why } : {}) });
    const around = allowedBeforehand ? NOBODY_ASKED : deps.around({ mode, ...turn }), scheduled = around.startedBy === "routine";
    const waits = around.startedBy === "person" || cardWaitMs === null ? {} : { waitsUntil: (deps.now ?? Date.now)() + Math.min(cardWaitMs, UNATTENDED_CARD_WAIT_MS) };
    const card = (held?: string, rule?: StoppedRule): StepCard => ({ outcome: "card", ...(held ? { held } : {}), ...(rule || waits.waitsUntil ? { rule: { ...rule, ...waits } } : {}), send: { key }, allowed: () => {
      if (CHECKED_EVERY_TIME.has(step.kind)) return;
      allowed.add(sameStep);
      if (turn.script && step.yesCovers !== undefined && rule?.stoppedBy !== "your-rule") allowed.add(step.yesCovers);
    } });
    const refuse = (rule: string, text: string) => {
      log("auto-denied", rule);
      return { outcome: "refused" as const, text };
    };

    const block = (why: string | undefined, held: string, rule: StoppedRule, whyBlocked: string): StepDecision =>
      ({ outcome: "refused", text: blockNote(deps.blocks.add(bot.id, { step: sameStep, held, rule }), why), blocked: { ...card(held, rule), logged: true, whyBlocked } });

    const goBy = ({ refusal }: StandingAnswer): StepDecision => refusal
      ? { ...refuse(refusal.earlierAnswer === "said-no" ? "declined-before" : "not-answered", refusal.text), earlierAnswer: refusal.earlierAnswer }
      : card(serverLine(deps.language(threadId), "server.approval.saidNo"));
    const earlier = standingAnswer({ bot, mode, threadId }, key, scheduled), drafted = step.kind === "message";
    const secondAiDecides = mode === "auto" && !step.mayBePaidAlready && (asks === "checked" || drafted || (step.kind === "buy" && !step.click));
    const neverAsk = earlier ? rulesMadeSince(earlier) : rules.neverAsk, yeses = earlier ? NO_YESES : allowed;
    if (earlier && !(secondAiDecides && neverAsk.length)) return goBy(earlier);
    const allowedByAnEarlierYes = () => turn.script !== undefined && step.yesCovers !== undefined && yeses.has(step.yesCovers);
    if (turn.script && yeses.has(sameStep)) return { outcome: "go" };
    if (!secondAiDecides) return allowedByAnEarlierYes() ? { outcome: "go" } : card();
    if (yeses.has(sameStep) || yeses.has(allowedBySecondAi()) || neverAsk.some((rule) => allowed.has(allowedBySecondAi(rule)))) return { outcome: "go" };

    const spoken = deps.language(threadId), asked = deps.blocks.takeAsked({ botId: bot.id, threadId }, sameStep);
    if (asked) {
      log("card-shown", "bot-asked");
      return { ...card(asked.held, asked.rule), logged: true };
    }
    const files = step.kind === "remote-command" ? [] : await filesNamedIn(input, step.sameAs?.folder ?? deps.folder(turn));
    const result = await checkStep(deps.reviewer(bot.id), {
      ...around,
      askFirstRules: rules.askFirst,
      neverAskRules: neverAsk,
      step: { kind: what, target: target ?? step.tool, details: account || reaches ? { ...(account ? { account } : {}), input, ...(reaches ? { reaches } : {}) } : input, ...(step.app ? { app: step.app } : {}), ...(click ? { click } : {}), ...(step.belongsToBot ? { belongsToBot: step.belongsToBot } : {}), ...(drafted ? { goesOutAsWritten: true as const } : {}), ...(files.length ? { files } : {}) },
    }, deps.limitMs);
    if (!live()) return refuse("stopped", STOPPED_STEP);
    const now = allowedBeforehand ? mode : deps.modeNow(turn);
    if (now !== mode && stricterMode(now, mode) === now) return decideFor({ ...turn, mode: now, live, cardWaitMs }, step);
    const meanwhile = standingAnswer({ bot, mode, threadId }, key, scheduled);
    const underNewerRule = meanwhile && result.outcome === "allow" && result.underRule && ruleIn(rulesMadeSince(meanwhile), result.underRule);
    if (meanwhile && !underNewerRule) return goBy(meanwhile);
    if (result.outcome === "allow") {
      if (!CHECKED_EVERY_TIME.has(step.kind)) allowed.add(allowedBySecondAi(result.underRule));
      log("auto-approved", result.underRule ? "never-ask-rule" : "allowed", result.underRule ?? result.why);
      return { outcome: "go", ...(result.underRule ? { underRule: result.underRule } : { secondAiAllowed: true }) };
    }
    if (result.outcome === "ask-first") {
      log("card-shown", "ask-first-rule", result.askFirstRule);
      return { ...card(serverLine(spoken, "server.approval.yourRule", { rule: result.askFirstRule }), { stoppedBy: "your-rule", askFirstRule: result.askFirstRule }), logged: true, whyBlocked: result.why };
    }
    if (allowedByAnEarlierYes()) return { outcome: "go" };
    const ruleOffer = result.outcome === "block" && result.ruleToAllow ? { ruleOffer: result.ruleToAllow } : undefined;
    const [reason, why] = result.outcome === "block" ? ["blocked", result.why] : [result.cause, result.detail];
    log(drafted ? "card-shown" : "auto-denied", drafted && result.outcome === "block" ? "draft" : reason, why);
    const whyBlocked = result.outcome === "block" ? result.why : serverLine(spoken, "server.checkIn.unchecked");
    if (drafted) return { ...card(undefined, ruleOffer), whyBlocked };
    return result.outcome === "block"
      ? block(result.why, serverLine(spoken, "server.approval.stopped", { why: result.why }), { stoppedBy: "second-ai", ...ruleOffer }, whyBlocked)
      : block(undefined, serverLine(spoken, "server.approval.unchecked"), { stoppedBy: "unchecked" }, whyBlocked);
  }

  const mayAct = ({ mode }: AllowedBeforehand): boolean => mode === "auto" || mode === "full";

  const decide: Decide = async (turn, step) => {
    const before = deps.allowedBeforehand(turn);
    if (!before) return decideFor(turn, step);
    if (ACTION_KINDS[step.kind].asks === "never") return { outcome: "go" };
    const decided = mayAct(before) ? await decideFor({ ...turn, mode: "auto" }, step, before) : undefined, after = deps.allowedBeforehand(turn);
    if (decided?.outcome === "go" && decided.underRule && after && mayAct(after) && ruleIn(rulesBeforehand(after, step).neverAsk, decided.underRule)) {
      if (step.kind !== "buy") return decided;
      after.purchases.start(decided.underRule, step);
      return { ...decided, mayTryOnce: true };
    }
    if (decided?.outcome === "card" && step.kind === "buy" && step.click) return { outcome: "refused", text: NOT_ALLOWED_BEFOREHAND, blocked: decided };
    before.refused(step, (decided?.outcome === "refused" ? decided.blocked : decided?.outcome === "card" ? decided : undefined)?.whyBlocked);
    return { outcome: "refused", text: NOT_ALLOWED_BEFOREHAND };
  };

  const declined = ({ bot, mode, threadId }: Pick<DecidingTurn, "bot" | "mode" | "threadId">, step: Step): SendDecline | undefined => {
    const earlier = mode === "auto" || mode === "supervised" ? standingAnswer({ bot, mode, threadId }, stepKey(step), false) : undefined;
    return earlier?.refusal?.earlierAnswer === "said-no" && !(mode === "auto" && rulesMadeSince(earlier).length) ? "refused-until-person-writes" : undefined;
  };

  async function refusedBeforeInSchedule(turn: DecidingTurn, step: Step): Promise<EarlierRefusal | undefined> {
    const refusal = standingAnswer(turn, stepKey(step), true)?.refusal;
    if (!refusal) return undefined;
    const decided = await decide(turn, step);
    return decided.outcome === "refused" && decided.earlierAnswer ? refusal : undefined;
  }

  return {
    decide, declined, refusedBeforeInSchedule,
    turnEnded: (threadId: string): void => { allowedInTurn.delete(threadId); },
    ruleTakenBack: (): void => { allowedInTurn.clear(); },
  };
}
