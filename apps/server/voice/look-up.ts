import { duration, workSoFar } from "../../../packages/shared/live-approval.ts";
import type { Message } from "../store.ts";
import { withoutAttachments } from "./typed-in-chat.ts";

const MESSAGES = 8;
const MESSAGE_CHARS = 4_000;
const RESULT_CHARS = 300;

export interface Standing {
  asks: string | undefined;
  work: { workedMs: number; steps: number; lastStep: string | null; lastStepAgoMs: number } | null;
  aboutToStart: boolean;
  lastResult: { text: string; agoMs: number } | null;
}

const cut = (text: string, chars: number): string => text.length <= chars ? text : `${text.slice(0, chars).trimEnd()}\u2026`;

export function standingOf({ asks, work, aboutToStart, lastResult }: Standing): string {
  const now = asks ? `You are waiting for the user. ${asks}`
    : work ? `Your work is not done: ${workSoFar(work.workedMs, work.steps, work.lastStep, work.lastStepAgoMs)}`
      : aboutToStart ? "Your work has the job and is about to start on it."
        : "No work is going on.";
  return [now, lastResult
    ? `The last result came ${duration(lastResult.agoMs)} ago: "${cut(lastResult.text.replace(/\s+/g, " ").trim(), RESULT_CHARS)}"`
    : "No result has come back on this call yet."].join(" ");
}

const isBetweenTheTwo = ({ role, kind, via, peerAsk, relayed, aside, forModel }: Message): boolean =>
  kind === "text" && (role === "user" || role === "bot") && via !== "call" && !peerAsk && !relayed && !aside && !forModel;

export function chatOf(messages: readonly Message[]): string {
  const written = messages.filter(isBetweenTheTwo).flatMap(({ role, text }) => {
    const words = withoutAttachments(text ?? "");
    return words ? [`${role === "user" ? "User" : "You"}: ${cut(words, MESSAGE_CHARS)}`] : [];
  }).slice(-MESSAGES);
  return written.length ? ["The last written messages of the chat, oldest first:", ...written].join("\n") : "Nothing is written in the chat.";
}
