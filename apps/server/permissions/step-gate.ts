import { CardNotAnswered, NOT_ALLOWED, type AskFirstAnswer, type AskFirstCardRequest } from "../ask-first.ts";
import type { ScriptRun } from "../script-run.ts";
import type { Decide, DecidingTurn, Step } from "./decide.ts";

export interface StepAsk {
  step: Step;
  card: Pick<AskFirstCardRequest, "tool" | "subject" | "change">;
  insteadOfCard?: string;
}

export type StepGate = (turn: DecidingTurn, asked: StepAsk, options: { signal: AbortSignal; script?: Pick<ScriptRun, "askOnce" | "decided"> }) => Promise<string | null>;

function whyNotAnswered(error: unknown): CardNotAnswered {
  if (error instanceof CardNotAnswered) return error;
  throw error;
}

export function createStepGate(deps: { decide: Decide; showCard(turn: DecidingTurn, card: AskFirstCardRequest, ended: AbortSignal): Promise<AskFirstAnswer> }): StepGate {
  return async (turn, { step, card, insteadOfCard }, { signal, script }) => {
    const deciding = deps.decide(turn, step);
    const decided = await (script ? script.decided(deciding) : deciding);
    if (insteadOfCard && (decided.outcome === "card" || (decided.outcome === "refused" && decided.blocked))) return insteadOfCard;
    if (decided.outcome === "refused") return decided.text;
    if (decided.outcome !== "card") return null;
    const ask = () => deps.showCard(turn, { ...card, kind: step.kind, held: decided.held, send: decided.send, rule: decided.rule }, signal);
    const answer = await (script ? script.askOnce(undefined, ask, (said) => said === "deny") : ask()).catch(whyNotAnswered);
    if (answer === "deny") return NOT_ALLOWED;
    if (answer !== "allow") return answer.message;
    decided.allowed();
    return null;
  };
}
