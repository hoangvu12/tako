import { createHash } from "node:crypto";

import { ACTION_KINDS, KINDS_A_READ_ONLY_BOT_MAY_DO, type ActionKind } from "../../../packages/shared/action-kinds.ts";
import { asksAbout, sendDecline, sendKey, writtenByPerson, type SendDecline, type SendRow } from "../../../packages/shared/declined-sends.ts";
import type { CardRuleField, PermissionRules } from "../../../packages/shared/permission-rules.ts";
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
  identity?: unknown;
  sameAs?: { command: string; folder: string };
  asked?: { requestId: string; summary: string };
  click?: { page: string; button: string };
  belongsToBot?: string;
  yesCovers?: string;
}

export interface StepCard {
  outcome: "card";
  held?: string;
  rule?: StoppedRule;
  send: { key: string };
  allowed(): void;
  logged?: true;
}

export type StoppedRule = Pick<CardRuleField, "stoppedBy" | "askFirstRule" | "ruleOffer" | "waitsUntil">;
export const botAskedFor = ({ rule }: StepCard): boolean => rule?.stoppedBy === "second-ai" || rule?.stoppedBy === "unchecked";
export type EarlierAnswer = "said-no" | "not-answered";
export interface EarlierRefusal { text: string; earlierAnswer: EarlierAnswer }
export type StepDecision = { outcome: "go"; underRule?: string; secondAiAllowed?: true } | { outcome: "refused"; text: string; readOnly?: true; earlierAnswer?: EarlierAnswer; blocked?: StepCard } | StepCard;
export type Decide = (turn: DecidingTurn, step: Step) => Promise<StepDecision>;
export type AroundTheStep = Pick<PermissionCheck, "conversation" | "startedBy" | "readOutsideTextSincePersonWrote">;

type AnsweredRow = SendRow & { at: number; card?: { answered?: string; expired?: boolean } };

export interface DecideDeps {
  reviewer(botId: string): PermissionReviewer | null;
  around(turn: DecidingTurn): AroundTheStep;
  rows(threadId: string): readonly AnsweredRow[];
  lastAnswer(botId: string, key: string): { threadId: string; at: number; saidNo: boolean } | undefined;
  rules(): PermissionRules;
  modeNow(turn: Pick<DecidingTurn, "bot" | "threadId">): TurnMode;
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
export const stepKey = (step: Step): string => sendKey([{ slug: step.tool, arguments: { input: inputOf(step), ...placeOf(step) } }]);

function declinedSince(rows: readonly AnsweredRow[], key: string) {
  const lastYes = rows.findLastIndex(({ card }) => card?.answered === "allow" && !card.send?.declined && asksAbout(card.send, key));
  return sendDecline(rows.slice(lastYes + 1), key);
}

const unansweredSince = (rows: readonly AnsweredRow[], key: string): boolean =>
  sendDecline(rows.map((row) => (row.card?.expired && row.card.send ? { ...row, card: { send: { ...row.card.send, declined: true as const } } } : row)), key) === "refused-until-person-writes";

const NO_YESES: ReadonlySet<string> = new Set();

export function createDecide(deps: DecideDeps) {
  const allowedInTurn = new Map<string, Set<string>>();

  function yesesFor({ threadId, script }: Pick<DecidingTurn, "threadId" | "script">, kind: ActionKind, askFirst: readonly string[]): Yeses {
    if (script) return kind === "remote-command" ? deps.scriptYeses.of(script.id, askFirst) : new Set<string>();
    const inTurn = allowedInTurn.get(threadId) ?? new Set<string>();
    allowedInTurn.set(threadId, inTurn);
    return inTurn;
  }

  function saidNoInAnotherChat({ bot, threadId }: Pick<DecidingTurn, "bot" | "threadId">, key: string): SendDecline | undefined {
    const last = deps.lastAnswer(bot.id, key);
    if (!last?.saidNo || last.threadId === threadId) return undefined;
    return deps.rows(threadId).some((row) => row.at > last.at && writtenByPerson(row)) ? "needs-new-card" : declinedSince(deps.rows(last.threadId), key);
  }

  function earlierRefusal({ mode, ...turn }: Pick<DecidingTurn, "bot" | "mode" | "threadId">, step: Step, scheduled: boolean): EarlierRefusal | undefined {
    const rows = deps.rows(turn.threadId), key = stepKey(step), refused = "refused-until-person-writes";
    if (declinedSince(rows, key) === refused || (scheduled && saidNoInAnotherChat(turn, key) === refused)) return { text: DECLINED_STEP, earlierAnswer: "said-no" };
    return mode === "auto" && unansweredSince(rows, key) ? { text: NOT_ANSWERED_STEP, earlierAnswer: "not-answered" } : undefined;
  }

  const decide: Decide = async ({ mode, live = () => true, cardWaitMs = UNATTENDED_CARD_WAIT_MS, ...turn }, step) => {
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

    const { input, target, account, click } = step, key = stepKey(step);
    const sameStep = createHash("sha256").update(JSON.stringify([step.tool, inputOf(step), placeOf(step)])).digest("hex");
    const allowedBySecondAi = (underRule = "") => JSON.stringify(["second-ai", underRule, sameStep]);
    const rules = deps.rules(), allowed = yesesFor(turn, step.kind, rules.askFirst);
    const log = (decision: DecisionRow["decision"], rule: string, why?: string) =>
      deps.log({ threadId, botId: bot.id, botName: bot.name, tool: step.tool, decision, source: "second-ai", rule, ...step.asked, ...(why ? { why } : {}) });
    const around = deps.around({ mode, ...turn }), scheduled = around.startedBy === "routine";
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

    const block = (why: string | undefined, held: string, rule: StoppedRule): StepDecision =>
      ({ outcome: "refused", text: blockNote(deps.blocks.add(bot.id, { step: sameStep, held, rule }), why), blocked: { ...card(held, rule), logged: true } });

    const refusedByAnEarlierAnswer = (): StepDecision | undefined => {
      const earlier = earlierRefusal({ bot, mode, threadId }, step, scheduled);
      return earlier && { ...refuse(earlier.earlierAnswer === "said-no" ? "declined-before" : "not-answered", earlier.text), earlierAnswer: earlier.earlierAnswer };
    };
    const before = refusedByAnEarlierAnswer();
    if (before) return before;
    const asksAgain = () => card(serverLine(deps.language(threadId), "server.approval.saidNo"));
    if (declinedSince(deps.rows(threadId), key) === "needs-new-card") return asksAgain();
    const asksAgainAfterNoElsewhere = scheduled && saidNoInAnotherChat(turn, key) === "needs-new-card", standing = asksAgainAfterNoElsewhere ? NO_YESES : allowed;
    const allowedByAnEarlierYes = () => turn.script !== undefined && step.yesCovers !== undefined && standing.has(step.yesCovers);
    if (turn.script && standing.has(sameStep)) return { outcome: "go" };
    const drafted = step.kind === "message", orderToConfirm = step.kind === "buy" && !step.click;
    if ((asks !== "checked" && !drafted && !orderToConfirm) || mode !== "auto") return asksAgainAfterNoElsewhere ? asksAgain() : allowedByAnEarlierYes() ? { outcome: "go" } : card();
    if (standing.has(sameStep) || standing.has(allowedBySecondAi()) || rules.neverAsk.some((rule) => allowed.has(allowedBySecondAi(rule)))) return { outcome: "go" };

    const spoken = deps.language(threadId), asked = deps.blocks.takeAsked({ botId: bot.id, threadId }, sameStep);
    if (asked) {
      log("card-shown", "bot-asked");
      return { ...card(asked.held, asked.rule), logged: true };
    }
    const files = step.kind === "remote-command" ? [] : await filesNamedIn(input, step.sameAs?.folder ?? deps.folder(turn));
    const result = await checkStep(deps.reviewer(bot.id), {
      ...around,
      askFirstRules: rules.askFirst,
      neverAskRules: rules.neverAsk,
      step: { kind: what, target: target ?? step.tool, details: account ? { account, input } : input, ...(step.app ? { app: step.app } : {}), ...(click ? { click } : {}), ...(step.belongsToBot ? { belongsToBot: step.belongsToBot } : {}), ...(drafted ? { goesOutAsWritten: true as const } : {}), ...(files.length ? { files } : {}) },
    }, deps.limitMs);
    if (!live()) return refuse("stopped", STOPPED_STEP);
    const now = deps.modeNow(turn);
    if (now !== mode && stricterMode(now, mode) === now) return decide({ ...turn, mode: now, live, cardWaitMs }, step);
    const meanwhile = refusedByAnEarlierAnswer();
    if (meanwhile) return meanwhile;
    if (result.outcome === "allow" && asksAgainAfterNoElsewhere && !result.underRule) {
      log("card-shown", "declined-before");
      return { ...asksAgain(), logged: true };
    }
    if (result.outcome === "allow") {
      if (!CHECKED_EVERY_TIME.has(step.kind)) allowed.add(allowedBySecondAi(result.underRule));
      log("auto-approved", result.underRule ? "never-ask-rule" : "allowed", result.underRule ?? result.why);
      return { outcome: "go", ...(result.underRule ? { underRule: result.underRule } : { secondAiAllowed: true }) };
    }
    if (result.outcome === "ask-first") {
      log("card-shown", "ask-first-rule", result.askFirstRule);
      return { ...card(serverLine(spoken, "server.approval.yourRule", { rule: result.askFirstRule }), { stoppedBy: "your-rule", askFirstRule: result.askFirstRule }), logged: true };
    }
    if (allowedByAnEarlierYes()) return { outcome: "go" };
    const ruleOffer = result.outcome === "block" && result.ruleToAllow ? { ruleOffer: result.ruleToAllow } : undefined;
    const [reason, why] = result.outcome === "block" ? ["blocked", result.why] : [result.cause, result.detail];
    log(drafted ? "card-shown" : "auto-denied", drafted && result.outcome === "block" ? "draft" : reason, why);
    if (drafted) return card(undefined, ruleOffer);
    return result.outcome === "block"
      ? block(result.why, serverLine(spoken, "server.approval.stopped", { why: result.why }), { stoppedBy: "second-ai", ...ruleOffer })
      : block(undefined, serverLine(spoken, "server.approval.unchecked"), { stoppedBy: "unchecked" });
  };

  const declined = ({ mode, threadId }: Pick<DecidingTurn, "mode" | "threadId">, step: Step): SendDecline | undefined =>
    mode === "auto" || mode === "supervised" ? declinedSince(deps.rows(threadId), stepKey(step)) : undefined;

  return {
    decide, declined,
    refusedBeforeInSchedule: (turn: Pick<DecidingTurn, "bot" | "mode" | "threadId">, step: Step): EarlierRefusal | undefined => earlierRefusal(turn, step, true),
    turnEnded: (threadId: string): void => { allowedInTurn.delete(threadId); },
    ruleTakenBack: (): void => { allowedInTurn.clear(); },
  };
}
