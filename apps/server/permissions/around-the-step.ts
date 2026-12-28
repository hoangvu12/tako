import type { WireMessage } from "../../../packages/shared/wire.ts";
import { questionTheyConfirmed, readOutsideContent, typedHere } from "../memory-trust.ts";
import type { RoutineRun } from "../routines.ts";
import { TAKO_SCRIPT_TOOL } from "../drivers/agents-script-tool.ts";
import type { AroundTheStep, DecidingTurn } from "./decide.ts";

const isScript = (name = "") => name.endsWith(TAKO_SCRIPT_TOOL);

type RunAround = Pick<RoutineRun, "routineId" | "triggerSource" | "eventSource" | "resultsThreadId" | "personWords" | "checkKey">;

export interface AroundDeps {
  path(threadId: string): readonly WireMessage[];
  activeRun(threadId: string): RunAround | null;
  handedOnByRun(turn: DecidingTurn): RunAround | null;
  savedInstructions(automationId: string): string | undefined;
  wordsPassedOn(turn: DecidingTurn): readonly { text: string }[];
  outsideDriven(threadId: string): boolean;
}

export function createAroundTheStep(deps: AroundDeps): (turn: DecidingTurn) => AroundTheStep {
  const wordsBehind = ({ personWords, routineId, eventSource, resultsThreadId }: RunAround): readonly string[] => {
    if (eventSource === "wait" && resultsThreadId) return typedHere(deps.path(resultsThreadId)).words;
    const task = deps.savedInstructions(routineId);
    return personWords ?? (task ? [task] : []);
  };
  const whoAsked = (turn: DecidingTurn): Omit<AroundTheStep, "readOutsideTextSincePersonWrote"> => {
    if (turn.script?.scheduleInstructions !== undefined) return { startedBy: "routine", personWordsOldestFirst: [turn.script.scheduleInstructions] };
    const run = deps.activeRun(turn.threadId);
    if (run) {
      return { startedBy: run.eventSource === "routine" ? "another bot" : run.triggerSource === "webhook" ? "outside event" : "routine", personWordsOldestFirst: wordsBehind(run) };
    }
    const path = deps.path(turn.threadId), { words, newestIsTheirs } = typedHere(path);
    if (newestIsTheirs) {
      const question = questionTheyConfirmed(path);
      return { startedBy: "person", personWordsOldestFirst: words, ...(question ? { botQuestionTheyConfirmed: question } : {}) };
    }
    if (path.findLast((message) => message.role === "user" && message.kind === "text")?.fromApp) return { startedBy: "outside event", personWordsOldestFirst: words };
    const passedOn = deps.wordsPassedOn(turn).map(({ text }) => text);
    if (passedOn.length) return { startedBy: "another bot", personWordsOldestFirst: passedOn };
    const handedOnBy = deps.handedOnByRun(turn);
    return handedOnBy ? { startedBy: "another bot", personWordsOldestFirst: wordsBehind(handedOnBy) } : { startedBy: "outside event", personWordsOldestFirst: words };
  };
  return (turn) => ({
    ...whoAsked(turn),
    readOutsideTextSincePersonWrote: turn.script?.scheduleInstructions !== undefined || readOutsideContent(deps.path(turn.threadId).filter(({ kind, tool }) => kind !== "activity" || tool?.ok !== undefined || isScript(tool?.name))) || deps.outsideDriven(turn.threadId)
      || [deps.activeRun(turn.threadId), deps.handedOnByRun(turn)].some((run) => run?.checkKey !== undefined),
  });
}
