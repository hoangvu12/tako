import type { Call } from "./running-call.ts";
import { duration, workSoFar } from "../../../packages/shared/live-approval.ts";
import { clipEnd } from "./look-ups/text.ts";

const RESULT_CHARS = 300;

export interface Standing {
  asks: string | undefined;
  work: { workedMs: number; steps: number; lastStep: string | null; lastStepAgoMs: number } | null;
  aboutToStart: boolean;
  lastResult: { text: string; agoMs: number } | null;
}

const ABOUT_TO_START = "Your work has the job and is about to start on it.";
const waitingFor = (asks: string): string => `You are waiting for the user. ${asks}`;
const lastResultOf = (last: Standing["lastResult"]): string => last
  ? `The last result came ${duration(last.agoMs)} ago: "${clipEnd(last.text.replace(/\s+/g, " ").trim(), RESULT_CHARS)}"`
  : "No result has come back on this call yet.";

export function standingOf({ asks, work, aboutToStart, lastResult }: Standing): string {
  const now = asks ? waitingFor(asks)
    : work ? `Your work is not done: ${workSoFar(work.workedMs, work.steps, work.lastStep, work.lastStepAgoMs)}`
      : aboutToStart ? ABOUT_TO_START
        : "No work is going on.";
  return `${now} ${lastResultOf(lastResult)}`;
}

export const callSoFar = ({ asks, work, aboutToStart, lastResult }: Standing): string =>
  [asks && waitingFor(asks), !asks && !work && aboutToStart && ABOUT_TO_START, lastResultOf(lastResult)].filter(Boolean).join(" ");

export function standingIn(call: Call, now: number, mayNarrate: boolean): Standing {
  const { last } = call.results;
  return {
    asks: [call.approval, call.question].find((open) => open && !open.submitted)?.asks.full,
    work: call.workStartedAt !== null && mayNarrate ? { workedMs: now - call.workStartedAt, steps: call.workSteps, lastStep: call.lastStep, lastStepAgoMs: now - call.lastStepAt } : null,
    aboutToStart: call.pendingCall.size > 0 || call.queuedIds.size > 0 || call.onTheWay.size > 0,
    lastResult: last ? { text: last.text, agoMs: now - last.at } : null,
  };
}
