import { NOT_ALLOWED, type AskFirstAnswer, type AskFirstCardRequest } from "../ask-first.ts";
import type { ScriptRun } from "../script-run.ts";
import type { Decide, DecidingTurn, Step } from "./decide.ts";

export interface StepAsk {
  step: Step;
  card: Pick<AskFirstCardRequest, "tool" | "subject" | "change">;
  insteadOfCard?: string;
}

export type StepGate = (turn: DecidingTurn, asked: StepAsk, options: { signal: AbortSignal; script?: Pick<ScriptRun, "askOnce" | "whileCardIsOpen"> }) => Promise<string | null>;

export function createStepGate(deps: { decide: Decide; showCard(turn: DecidingTurn, card: AskFirstCardRequest, ended: AbortSignal): Promise<AskFirstAnswer> }): StepGate {
  return async (turn, { step, card, insteadOfCard }, { signal, script }) => {
    const deciding = deps.decide(turn, step);
    const decided = await (script ? script.whileCardIsOpen(deciding) : deciding);
    if (decided.outcome === "refused") return decided.text;
    if (insteadOfCard && decided.outcome !== "go") return insteadOfCard;
    if (decided.outcome !== "card") return null;
    const ask = () => deps.showCard(turn, { ...card, kind: step.kind, held: decided.held, send: decided.send }, signal);
    const answer = await (script ? script.askOnce(undefined, ask, (said) => said === "deny") : ask());
    if (answer === "deny") return NOT_ALLOWED;
    decided.allowed();
    return null;
  };
}
