import type { WireMessage } from "../../../packages/shared/wire.ts";
import { readOutsideContent, typedInThisChat } from "../memory-trust.ts";
import type { RoutineRun } from "../routines.ts";
import { TAKO_SCRIPT_TOOL } from "../drivers/agents-script-tool.ts";
import { conversationIn, type Said } from "./conversation.ts";
import type { AroundTheStep, DecidingTurn } from "./decide.ts";

const isScript = (name = "") => name.endsWith(TAKO_SCRIPT_TOOL);

type RunAround = Pick<RoutineRun, "routineId" | "triggerSource" | "eventSource" | "resultsThreadId" | "personWords" | "checkKey" | "startedAt">;

export interface AroundDeps {
  path(threadId: string): readonly WireMessage[];
  activeRun(threadId: string): RunAround | null;
  handedOnByRoutine(turn: DecidingTurn): { run?: RunAround } | null;
  savedInstructions(automationId: string): string | undefined;
  wordsPassedOn(turn: DecidingTurn): readonly { id: string }[];
  outsideDriven(threadId: string): boolean;
}

export function createAroundTheStep(deps: AroundDeps): (turn: DecidingTurn) => AroundTheStep {
  const savedTask = (text: string): Said => ({ by: "saved task", text });
  const saidBehind = ({ personWords, routineId, eventSource, resultsThreadId, startedAt = Infinity }: RunAround): Said[] => {
    if (eventSource === "wait" && resultsThreadId) return conversationIn(deps.path(resultsThreadId).filter((message) => message.at < startedAt || !typedInThisChat(message)));
    if (eventSource === "job") return (personWords ?? []).map((text) => ({ by: "person", text }));
    const task = deps.savedInstructions(routineId);
    return (personWords ?? (task ? [task] : [])).map(savedTask);
  };
  const thisTurn = (path: readonly WireMessage[]) => conversationIn(path.slice(Math.max(0, path.findLastIndex(({ role, kind }) => role === "user" && kind === "text"))));
  const sinceRunBegan = (path: readonly WireMessage[], { startedAt = 0 }: RunAround) => path.filter(({ at }) => at >= startedAt);
  const duringRun = (path: readonly WireMessage[], run: RunAround) => conversationIn(sinceRunBegan(path, run).filter((message) => !typedInThisChat(message)));
  const whoAsked = (turn: DecidingTurn): Omit<AroundTheStep, "readOutsideTextSincePersonWrote"> => {
    if (turn.script?.scheduleInstructions !== undefined) return { startedBy: "routine", conversation: [savedTask(turn.script.scheduleInstructions)] };
    const path = deps.path(turn.threadId), run = deps.activeRun(turn.threadId);
    if (run) {
      const startedBy = run.eventSource === "routine" ? "another bot" : run.triggerSource === "webhook" ? "outside event" : "routine";
      return { startedBy, conversation: [...saidBehind(run), ...(run.eventSource === "wait" && run.resultsThreadId === turn.threadId ? [] : duringRun(path, run))] };
    }
    const newest = path.findLast((message) => message.role === "user" && message.kind === "text");
    if (newest && typedInThisChat(newest)) return { startedBy: "person", conversation: conversationIn(path) };
    if (newest?.fromApp) return { startedBy: "outside event", conversation: conversationIn(path) };
    const passedOn = deps.wordsPassedOn(turn);
    if (passedOn.length) return { startedBy: "another bot", conversation: conversationIn(path, passedOn) };
    const handedOnBy = deps.handedOnByRoutine(turn);
    return handedOnBy ? { startedBy: "another bot", conversation: [...(handedOnBy.run ? saidBehind(handedOnBy.run) : []), ...thisTurn(path)] } : { startedBy: "outside event", conversation: conversationIn(path) };
  };
  const readOutside = (turn: DecidingTurn): boolean => {
    const path = deps.path(turn.threadId), run = deps.activeRun(turn.threadId);
    return readOutsideContent((run ? sinceRunBegan(path, run) : path).filter(({ kind, tool }) => kind !== "activity" || tool?.ok !== undefined || isScript(tool?.name)), { whole: run !== null });
  };
  return (turn) => ({
    ...whoAsked(turn),
    readOutsideTextSincePersonWrote: turn.script?.scheduleInstructions !== undefined || readOutside(turn) || deps.outsideDriven(turn.threadId)
      || [deps.activeRun(turn.threadId), deps.handedOnByRoutine(turn)?.run].some((run) => run?.checkKey !== undefined),
  });
}
