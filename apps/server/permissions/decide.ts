import { createHash } from "node:crypto";

import { ACTION_KINDS, KINDS_A_READ_ONLY_BOT_MAY_DO, type ActionKind } from "../../../packages/shared/action-kinds.ts";
import { sendDecline, sendKey, type SendDecline, type SendRow } from "../../../packages/shared/declined-sends.ts";
import type { CardRuleField, PermissionRules } from "../../../packages/shared/permission-rules.ts";
import { stricterMode, type TurnMode } from "../../../packages/shared/permissions.ts";
import { READ_ONLY_STEP } from "../ask-first.ts";
import type { DecisionRow } from "../decision-log.ts";
import { serverLine } from "../server-lines.ts";
import type { PermissionReviewer } from "../side-jobs.ts";
import type { PermissionCheck } from "./check-question.ts";
import { checkStep } from "./checker.ts";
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
export type StepDecision = { outcome: "go"; underRule?: string; secondAiAllowed?: true } | { outcome: "refused"; text: string; readOnly?: true } | StepCard;
export type Decide = (turn: DecidingTurn, step: Step) => Promise<StepDecision>;
export type AroundTheStep = Pick<PermissionCheck, "personWordsOldestFirst" | "botQuestionTheyConfirmed" | "startedBy" | "readOutsideTextSincePersonWrote">;

type AnsweredRow = SendRow & { card?: { answered?: string } };

export interface DecideDeps {
  reviewer(botId: string): PermissionReviewer | null;
  around(turn: DecidingTurn): AroundTheStep;
  rows(threadId: string): readonly AnsweredRow[];
  rules(): PermissionRules;
  modeNow(turn: Pick<DecidingTurn, "bot" | "threadId">): TurnMode;
  now?(): number;
  language(threadId: string): string | undefined;
  log(row: Omit<DecisionRow, "at">): void;
  scriptYeses: ScriptYeses;
  limitMs?: number;
}

const DECLINED_STEP = "Tako did not do this: the person already said no to this exact step in this chat. Do not try it again or do the same thing another way; tell them it was not done, unless they ask you for it again.";

const STOPPED_STEP = "Tako did not do this: the turn was stopped.";
export const UNATTENDED_CARD_WAIT_MS = 30 * 60_000;
const CHECKED_EVERY_TIME: ReadonlySet<ActionKind> = new Set<ActionKind>(["browser-commit", "computer-commit", "message", "buy"]);

const placeOf = ({ target, account, identity, click }: Step) => ({ target, account, identity, click });
const keyOf = (step: Step) => sendKey([{ slug: step.tool, arguments: { input: step.input, ...placeOf(step) } }]);

function declinedSince(rows: readonly AnsweredRow[], key: string) {
  const lastYes = rows.findLastIndex(({ card }) => card?.send?.key === key && !card.send.declined && card.answered === "allow");
  return sendDecline(rows.slice(lastYes + 1), key);
}

export function createDecide(deps: DecideDeps) {
  const allowedInTurn = new Map<string, Set<string>>();

  function yesesFor({ threadId, script }: Pick<DecidingTurn, "threadId" | "script">, kind: ActionKind, askFirst: readonly string[]): Yeses {
    if (script) return kind === "remote-command" ? deps.scriptYeses.of(script.id, askFirst) : new Set<string>();
    const inTurn = allowedInTurn.get(threadId) ?? new Set<string>();
    allowedInTurn.set(threadId, inTurn);
    return inTurn;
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

    const { input, target, account, click } = step, key = keyOf(step);
    const sameStep = createHash("sha256").update(JSON.stringify([step.tool, input, placeOf(step)])).digest("hex");
    const allowedBySecondAi = (underRule = "") => JSON.stringify(["second-ai", underRule, sameStep]);
    const rules = deps.rules(), allowed = yesesFor(turn, step.kind, rules.askFirst);
    const allowedByAnEarlierYes = () => turn.script !== undefined && step.yesCovers !== undefined && allowed.has(step.yesCovers);
    const log = (decision: DecisionRow["decision"], rule: string, why?: string) =>
      deps.log({ threadId, botId: bot.id, botName: bot.name, tool: step.tool, decision, source: "second-ai", rule, ...step.asked, ...(why ? { why } : {}) });
    const around = deps.around({ mode, ...turn });
    const waits = around.startedBy === "person" || cardWaitMs === null ? {} : { waitsUntil: (deps.now ?? Date.now)() + Math.min(cardWaitMs, UNATTENDED_CARD_WAIT_MS) };
    const card = (held?: string, rule?: StoppedRule): StepCard => ({ outcome: "card", ...(held ? { held } : {}), ...(rule || waits.waitsUntil ? { rule: { ...rule, ...waits } } : {}), send: { key }, allowed: () => {
      if (CHECKED_EVERY_TIME.has(step.kind)) return;
      allowed.add(sameStep);
      if (turn.script && step.yesCovers !== undefined && rule?.stoppedBy !== "your-rule") allowed.add(step.yesCovers);
    } });
    const refuse = (rule: string, text: string): StepDecision => {
      log("auto-denied", rule);
      return { outcome: "refused", text };
    };

    const decline = () => declinedSince(deps.rows(threadId), key);
    const before = decline();
    if (before === "refused-until-person-writes") return refuse("declined-before", DECLINED_STEP);
    if (before === "needs-new-card") return card(serverLine(deps.language(threadId), "server.approval.saidNo"));
    if (turn.script && allowed.has(sameStep)) return { outcome: "go" };
    const drafted = step.kind === "message", orderToConfirm = step.kind === "buy" && !step.click;
    if ((asks !== "checked" && !drafted && !orderToConfirm) || mode !== "auto") return allowedByAnEarlierYes() ? { outcome: "go" } : card();
    if (allowed.has(sameStep) || ["", ...rules.neverAsk].some((rule) => allowed.has(allowedBySecondAi(rule)))) return { outcome: "go" };

    const spoken = deps.language(threadId);
    const result = await checkStep(deps.reviewer(bot.id), {
      ...around,
      askFirstRules: rules.askFirst,
      neverAskRules: rules.neverAsk,
      step: { kind: what, target: target ?? step.tool, details: account ? { account, input } : input, ...(step.app ? { app: step.app } : {}), ...(click ? { click } : {}), ...(step.belongsToBot ? { belongsToBot: step.belongsToBot } : {}), ...(drafted ? { goesOutAsWritten: true as const } : {}) },
    }, deps.limitMs);
    if (!live()) return refuse("stopped", STOPPED_STEP);
    const now = deps.modeNow(turn);
    if (now !== mode && stricterMode(now, mode) === now) return decide({ ...turn, mode: now, live, cardWaitMs }, step);
    if (decline() === "refused-until-person-writes") return refuse("declined-before", DECLINED_STEP);
    if (result.outcome === "allow") {
      if (!CHECKED_EVERY_TIME.has(step.kind)) allowed.add(allowedBySecondAi(result.underRule));
      log("auto-approved", result.underRule ? "never-ask-rule" : "allowed", result.underRule ?? result.why);
      return { outcome: "go", ...(result.underRule ? { underRule: result.underRule } : { secondAiAllowed: true }) };
    }
    if (result.outcome === "ask" && result.askFirstRule) {
      log("card-shown", "ask-first-rule", result.askFirstRule);
      return { ...card(serverLine(spoken, "server.approval.yourRule", { rule: result.askFirstRule }), { stoppedBy: "your-rule", askFirstRule: result.askFirstRule }), logged: true };
    }
    if (allowedByAnEarlierYes()) return { outcome: "go" };
    if (drafted) {
      log("card-shown", result.outcome === "ask" ? "draft" : result.cause, result.outcome === "ask" ? result.why : result.detail);
      return card(undefined, result.outcome === "ask" && result.ruleToAllow ? { ruleOffer: result.ruleToAllow } : undefined);
    }
    if (result.outcome === "ask") {
      log("card-shown", "stopped", result.why);
      return { ...card(serverLine(spoken, "server.approval.stopped", { why: result.why }), { stoppedBy: "second-ai", ...(result.ruleToAllow ? { ruleOffer: result.ruleToAllow } : {}) }), logged: true };
    }
    log("card-shown", result.cause, result.detail);
    return { ...card(serverLine(spoken, "server.approval.unchecked"), { stoppedBy: "unchecked" }), logged: true };
  };

  const declined = ({ mode, threadId }: Pick<DecidingTurn, "mode" | "threadId">, step: Step): SendDecline | undefined =>
    mode === "auto" || mode === "supervised" ? declinedSince(deps.rows(threadId), keyOf(step)) : undefined;

  return {
    decide, declined,
    turnEnded: (threadId: string): void => { allowedInTurn.delete(threadId); },
    ruleTakenBack: (): void => { allowedInTurn.clear(); },
  };
}
