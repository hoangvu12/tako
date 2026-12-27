import type { WireMessage } from "../../../packages/shared/wire.ts";
import { questionTheyConfirmed, readOutsideContent, typedHere } from "../memory-trust.ts";
import type { Routine, RoutineRun } from "../routines.ts";
import { TAKO_SCRIPT_TOOL } from "../drivers/agents-script-tool.ts";
import type { AroundTheStep, DecidingTurn } from "./decide.ts";

const isScript = (name = "") => name.endsWith(TAKO_SCRIPT_TOOL);

export interface AroundDeps {
  path(threadId: string): readonly WireMessage[];
  activeRun(threadId: string): Pick<RoutineRun, "routineId" | "triggerSource"> | null;
  routine(id: string): Pick<Routine, "prompt"> | undefined;
  wordsPassedOn(turn: DecidingTurn): readonly { text: string }[];
  outsideDriven(threadId: string): boolean;
}

export function createAroundTheStep(deps: AroundDeps): (turn: DecidingTurn) => AroundTheStep {
  const whoAsked = (turn: DecidingTurn): Omit<AroundTheStep, "readOutsideTextSincePersonWrote"> => {
    const run = deps.activeRun(turn.threadId);
    if (run) {
      const task = deps.routine(run.routineId)?.prompt;
      return { startedBy: run.triggerSource === "webhook" ? "outside event" : "routine", personWordsOldestFirst: task ? [task] : [] };
    }
    const path = deps.path(turn.threadId), { words, newestIsTheirs } = typedHere(path);
    if (newestIsTheirs) {
      const question = questionTheyConfirmed(path);
      return { startedBy: "person", personWordsOldestFirst: words, ...(question ? { botQuestionTheyConfirmed: question } : {}) };
    }
    if (path.findLast((message) => message.role === "user" && message.kind === "text")?.fromApp) return { startedBy: "outside event", personWordsOldestFirst: words };
    const passedOn = deps.wordsPassedOn(turn).map(({ text }) => text);
    return passedOn.length ? { startedBy: "another bot", personWordsOldestFirst: passedOn } : { startedBy: "outside event", personWordsOldestFirst: words };
  };
  return (turn) => ({
    ...whoAsked(turn),
    readOutsideTextSincePersonWrote: readOutsideContent(deps.path(turn.threadId).filter(({ kind, tool }) => kind !== "activity" || tool?.ok !== undefined || isScript(tool?.name))) || deps.outsideDriven(turn.threadId),
  });
}
