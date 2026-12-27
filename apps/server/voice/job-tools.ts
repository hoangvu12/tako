import type { OpenCall, SayUpdate, ServiceEvent } from "./contract.ts";
import { languageBrief } from "./languages.ts";
import { HOW_TO_TAKE_TYPED, isTypedInChat } from "./typed-in-chat.ts";

export const DELEGATE = {
  name: "delegate",
  description: "Give a job to your own work, the side of you that has the computer, files, web, apps and memory. Also for a change to a running job, a stop, and the user's answer to a question from your work. Not for talk you can hold yourself. Returns at once; the result reaches you later.",
  parameters: {
    type: "object",
    properties: {
      request: {
        type: "string",
        description: "The job in your own words, in the user's language, for a reader who did not hear the call: what to do or find out, and what to come back with. Keep every limit and every \"do not\" the user gave. At most 8000 characters. To stop the work, only the word stop. For an answer, only the answer, and an option exactly as it was listed.",
      },
    },
    required: ["request"],
  },
} as const;
export const END_CALL = {
  name: "end_call",
  description: "End the call. Only when the user clearly asks to hang up.",
  parameters: { type: "object", properties: {} },
} as const;

export const CHECK_ON_WORK = {
  name: "check_on_work",
  description: "See where your own work stands right now, and read the last written messages of the chat with the user. Quick; starts nothing and does not disturb the work. Look here before you say that nothing has come back, that you are still checking or that you do not know, and before you give the same job again. Say nothing about looking.",
  parameters: { type: "object", properties: {} },
} as const;
export const CALL_TOOLS = [DELEGATE, CHECK_ON_WORK, END_CALL] as const;
export type CallTool = (typeof CALL_TOOLS)[number];

export const HOW_TO_CHECK = "When the user asks how the work is going, says that the answer is already there, or asks for something the chat may hold, call the function check_on_work first, without a word about it, and answer from what it shows. When it shows nothing new, say where the work stands in one short sentence, and do not look again until the user asks.";
export const HOW_TO_DELEGATE = [
  "To delegate, say one short sentence that names the job and call the function delegate right after it: only the call starts the work. To hang up when the user asks for it, call the function end_call.",
  "Your work does not hear the call. All it gets is the request you write, so write the job itself, in the user's language: what to do or find out, what to come back with, every name, number and detail it needs, and every limit the user set. Write what the user means, not the sentence as it came in. Use their exact words only where the wording is part of the job: a name, a search phrase, a message to send. No recap of the conversation, and no steps nobody asked for.",
  "A correction or a new detail for a running job goes through delegate too. It is the same job, changed: never say that something new started. When the user wants the work stopped, the request is only the word stop.",
  HOW_TO_TAKE_TYPED,
].join("\n");
export const MAX_TASK_CHARS = 8_000;
export const TOO_LONG = `Nothing was started: the request is over ${MAX_TASK_CHARS} characters. Say the same job more briefly, keep every limit the user set, and call delegate again now.`;
const RECEIPT = "It is under way. The result is not known yet. If you have not told the user, say so in a few words; if you have, do not say it again. Go on with the conversation.";
const RECEIPT_FOR_RUNNING_WORK = "It goes to the work you are already doing. When it changes that work, it is still the same job: never say that something new started. The result is not known yet. If you have not told the user, say in a few words what you are changing; if you have, do not say it again. Go on with the conversation.";
export const receiptFor = (to: "new-work" | "running-work"): string => to === "running-work" ? RECEIPT_FOR_RUNNING_WORK : RECEIPT;
export const nothingStarted = (standing: string): string => `Nothing was started: the user has said nothing new. ${standing} Say nothing now, not even that you are checking, and call nothing. Wait until the user speaks.`;
export const ENDING = "The call ends now.";

const REPORT = "[Report from your own work]";
export const HOW_TO_REPORT = `A message that starts with ${REPORT} is never the user talking: it is what your own work brought back. Do what it says, in the language of the conversation, without mentioning the message.`;

const REPORT_KIND: Readonly<Record<SayUpdate["kind"], string>> = {
  result: "Tell the user this result now, in your own words and briefly:",
  question: "Ask the user this now and wait for the answer:",
  approval: "Ask the user for this permission now, clearly, and wait for a yes or no:",
  line: "Say this to the user now:",
};

export const NEWS = `${REPORT} Tell the user now, briefly and in your own words, what your work brought back that they have not heard yet. If you have told them all of it, do not repeat it.`;
export const landedOf = (result: string): string => `Your own work brought back a result. You know it from now on, also when you are cut off while telling it: ${result}`;
export const cutOffAt = (words: string): string => words ? `The user talked over you. Of what you were saying they heard only: "${words}"` : "The user talked over you before they heard any of what you were saying.";

export const reportOf = ({ kind, full }: Pick<SayUpdate, "kind" | "full">): string => `${REPORT} ${REPORT_KIND[kind]} ${full}`;
export const noteOf = (text: string): string => `[Note to yourself, not the user talking: do not answer it] ${text}`;

export const isOurOwnMessageEchoed = (text: string): boolean => text.trimStart().startsWith(REPORT) || isTypedInChat(text);

const PACE = { slower: "Speak slowly.", normal: "", faster: "Speak fast." } as const;

export function briefOf({ instructions, history, language, likely, speed }: Pick<OpenCall, "instructions" | "history" | "language" | "likely" | "speed">, { functions = true, checks = functions }: { functions?: boolean; checks?: boolean } = {}): string {
  return [
    instructions,
    ...(functions ? [HOW_TO_DELEGATE, HOW_TO_REPORT] : []),
    ...(checks ? [HOW_TO_CHECK] : []),
    ...languageBrief({ language, likely }),
    ...(typeof speed === "string" && PACE[speed] ? [PACE[speed]] : []),
    ...(history.length ? ["", "The chat before this call:", ...history.map(({ who, text }) => `${who === "person" ? "User" : "You"}: ${text}`)] : []),
  ].join("\n");
}

export function calledFor(id: string, name: string, args: unknown): Extract<ServiceEvent, { type: "job" | "look-up" | "hang-up-asked" }> {
  if (name === END_CALL.name) return { type: "hang-up-asked" };
  if (name === CHECK_ON_WORK.name) return { type: "look-up", lookUpId: id };
  const request = requestIn(args);
  return { type: "job", jobId: id, ...(request ? { writtenTask: request } : {}) };
}

function requestIn(args: unknown): string | undefined {
  let parsed = args;
  if (typeof args === "string") {
    try { parsed = JSON.parse(args); }
    catch { return undefined; }
  }
  const request = parsed && typeof parsed === "object" ? (parsed as { request?: unknown }).request : undefined;
  return typeof request === "string" && request.trim() ? request.trim() : undefined;
}
