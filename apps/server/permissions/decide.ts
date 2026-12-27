import { createHash } from "node:crypto";

import { ACTION_KINDS, type ActionKind } from "../../../packages/shared/action-kinds.ts";
import type { ApprovalMode } from "../../../packages/shared/approval-mode.ts";
import { sendDecline, sendKey, type SendDecline, type SendRow } from "../../../packages/shared/declined-sends.ts";
import type { DecisionRow } from "../decision-log.ts";
import { serverLine } from "../server-lines.ts";
import type { PermissionReviewer } from "../side-jobs.ts";
import type { PermissionCheck } from "./check-question.ts";
import { checkStep } from "./checker.ts";

export interface DecidingTurn {
  bot: { id: string; name: string };
  threadId: string;
  generation?: string;
  handoffId?: string;
  level: ApprovalMode;
  live?(): boolean;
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
}

export interface StepCard {
  outcome: "card";
  held?: string;
  send: { key: string };
  allowed(): void;
  logged?: true;
}

export type StepDecision = { outcome: "level decides" } | { outcome: "go" } | { outcome: "refused"; text: string } | StepCard;
export type Decide = (turn: DecidingTurn, step: Step) => Promise<StepDecision>;
export type AroundTheStep = Pick<PermissionCheck, "personWordsOldestFirst" | "botQuestionTheyConfirmed" | "startedBy" | "readOutsideTextSincePersonWrote">;

type AnsweredRow = SendRow & { card?: { answered?: string } };

export interface DecideDeps {
  reviewer(botId: string): PermissionReviewer | null;
  around(turn: DecidingTurn): AroundTheStep;
  rows(threadId: string): readonly AnsweredRow[];
  language(threadId: string): string | undefined;
  log(row: Omit<DecisionRow, "at">): void;
  limitMs?: number;
}

const DECLINED_STEP = "Tako did not do this: the person already said no to this exact step in this chat. Do not try it again or do the same thing another way; tell them it was not done, unless they ask you for it again.";

const STOPPED_STEP = "Tako did not do this: the turn was stopped.";
const PRESSES: ReadonlySet<ActionKind> = new Set<ActionKind>(["browser-commit", "computer-commit"]);

const placeOf = ({ target, account, identity, click }: Step) => ({ target, account, identity, click });
const keyOf = (step: Step) => sendKey([{ slug: step.tool, arguments: { input: step.input, ...placeOf(step) } }]);

function declinedSince(rows: readonly AnsweredRow[], key: string) {
  const lastYes = rows.findLastIndex(({ card }) => card?.send?.key === key && !card.send.declined && card.answered === "allow");
  return sendDecline(rows.slice(lastYes + 1), key);
}

export function createDecide(deps: DecideDeps) {
  const allowedInTurn = new Map<string, Set<string>>();

  const decide: Decide = async ({ level, live = () => true, ...turn }, step) => {
    if (level !== "auto") return { outcome: "level decides" };
    const { asks, what } = ACTION_KINDS[step.kind];
    if (asks === "never") return { outcome: "go" };

    const { bot, threadId } = turn;
    const { input, target, account, click } = step, key = keyOf(step);
    const sameStep = createHash("sha256").update(JSON.stringify([step.tool, input, placeOf(step)])).digest("hex");
    const allowed = allowedInTurn.get(threadId) ?? new Set<string>();
    allowedInTurn.set(threadId, allowed);
    const log = (decision: DecisionRow["decision"], rule: string, why?: string) =>
      deps.log({ threadId, botId: bot.id, botName: bot.name, tool: step.tool, decision, source: "second-ai", rule, ...step.asked, ...(why ? { why } : {}) });
    const card = (held?: string): StepCard => ({ outcome: "card", ...(held ? { held } : {}), send: { key }, allowed: () => { if (!PRESSES.has(step.kind)) allowed.add(sameStep); } });
    const refuse = (rule: string, text: string): StepDecision => {
      log("auto-denied", rule);
      return { outcome: "refused", text };
    };

    const decline = () => declinedSince(deps.rows(threadId), key);
    const before = decline();
    if (before === "refused-until-person-writes") return refuse("declined-before", DECLINED_STEP);
    if (before === "needs-new-card") return card(serverLine(deps.language(threadId), "server.approval.saidNo"));
    if (asks !== "checked") return card();
    if (allowed.has(sameStep)) return { outcome: "go" };

    const result = await checkStep(deps.reviewer(bot.id), {
      ...deps.around({ level, ...turn }),
      askFirstRules: [],
      neverAskRules: [],
      step: { kind: what, target: target ?? step.tool, details: account ? { account, input } : input, ...(step.app ? { app: step.app } : {}), ...(click ? { click } : {}) },
    }, deps.limitMs);
    if (!live()) return refuse("stopped", STOPPED_STEP);
    if (decline() === "refused-until-person-writes") return refuse("declined-before", DECLINED_STEP);
    if (result.outcome === "allow") {
      if (!PRESSES.has(step.kind)) allowed.add(sameStep);
      log("auto-approved", "allowed", result.why);
      return { outcome: "go" };
    }
    if (result.outcome === "ask") {
      log("card-shown", "stopped", result.why);
      return { ...card(serverLine(deps.language(threadId), "server.approval.stopped", { why: result.why })), logged: true };
    }
    log("card-shown", result.cause, result.detail);
    return { ...card(serverLine(deps.language(threadId), "server.approval.unchecked")), logged: true };
  };

  const declined = ({ level, threadId }: Pick<DecidingTurn, "level" | "threadId">, step: Step): SendDecline | undefined =>
    level === "auto" ? declinedSince(deps.rows(threadId), keyOf(step)) : undefined;

  return { decide, declined, turnEnded: (threadId: string): void => { allowedInTurn.delete(threadId); } };
}
