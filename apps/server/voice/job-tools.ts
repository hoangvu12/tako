import type { OpenCall, SayUpdate, ServiceEvent } from "./contract.ts";
import { languageBrief } from "./languages.ts";
import type { LookUp } from "./look-ups/contract.ts";
import { LOOK_UPS } from "./look-ups/look-ups.ts";
import { HOW_TO_TAKE_TYPED, isTypedInChat } from "./typed-in-chat.ts";
import { howToKeepWishes, KEEP_WISHES, wishesIn } from "./wishes.ts";

export type CallTool = Pick<LookUp, "name" | "description" | "parameters">;

export const DELEGATE = {
  name: "delegate",
  description: "Give a job to your own work, the side of you that has the computer, files, web, apps and memory. Also for a change to a running job, a stop, and the user's answer to a question from your work. Never for a greeting, thanks or other talk you can hold yourself. Returns at once; the result reaches you later.",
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

export const KEEP_QUIET = {
  name: "keep_quiet",
  description: "End your turn without a word, because nothing is wanted from you: the user talks to someone else, thinks aloud, or there is only noise around them, or you have just said what you are doing. Not when the user asked you something, and not when they have not heard a result or a question yet.",
  parameters: { type: "object", properties: {} },
} as const;

export const CALL_TOOLS: readonly CallTool[] = [DELEGATE, ...LOOK_UPS.map(({ name, description, parameters }) => ({ name, description, parameters })), KEEP_WISHES, KEEP_QUIET, END_CALL];

const howToLookUp = (lookUps: readonly LookUp[]): string => [
  `Some of what the user asks is already known here, and you can look at it yourself while you talk: ${lookUps.map(({ name, holds }) => `${holds} (${name})`).join("; ")}. When the user asks about earlier work, what happened, what was said, what changed or where the work stands, call that function first, without a word about it, and answer from what it shows as something you know. This goes before every other rule on delegating and on status notes.`,
  "Delegate only work the user asks for: something to do, to decide, or to find out where these functions do not reach, such as files, the web or mail. Never look and delegate for the same sentence of the user. When the look does not hold the answer, or shows nothing new, say so in one short sentence, and do not look again until the user asks.",
].join("\n");
const howToKeepQuiet = (by: string | null): string =>
  `Not everything you hear is for you. When the user talks to someone else or thinks aloud, when there is only noise, or when you have just said what you are doing and nothing is new, ${by ? `call the function ${by} and say nothing before or after it` : "stay silent"}. When the user asked you something, or has not heard a result or a question from your work yet, speak.`;
const HOW_TO_DELEGATE = [
  "To delegate, say one short sentence that names the job and call the function delegate right after it: only the call starts the work. To hang up when the user asks for it, call the function end_call.",
  "Your work does not hear the call. All it gets is the request you write, so write the job itself, in the user's language: what to do or find out, what to come back with, every name, number and detail it needs, and every limit the user set. Write what the user means, not the sentence as it came in. Use their exact words only where the wording is part of the job: a name, a search phrase, a message to send. No recap of the conversation, and no steps nobody asked for.",
  "A correction or a new detail for a running job goes through delegate too. It is the same job, changed: never say that something new started. When the user wants the work stopped, the request is only the word stop.",
  HOW_TO_TAKE_TYPED,
].join("\n");
export const MAX_TASK_CHARS = 8_000;
export const TOO_LONG = `Nothing was started: the request is over ${MAX_TASK_CHARS} characters. Say the same job more briefly, keep every limit the user set, and call delegate again now.`;
export const SAY_NOTHING = "Say nothing now, not even that you are checking, and call nothing. Wait until the user speaks.";
const RECEIPT = "It is under way. The result is not known yet. If you have not told the user, say so in a few words; if you have, do not say it again. Go on with the conversation.";
const RECEIPT_FOR_RUNNING_WORK = "It goes to the work you are already doing. When it changes that work, it is still the same job: never say that something new started. The result is not known yet. If you have not told the user, say in a few words what you are changing; if you have, do not say it again. Go on with the conversation.";
const QUIET_RECEIPT = "It is under way. The user wants no talk while you work. Say nothing now; the result comes by itself.";
export const receiptFor = (to: "new-work" | "running-work", isQuiet: boolean): string => isQuiet ? QUIET_RECEIPT : to === "running-work" ? RECEIPT_FOR_RUNNING_WORK : RECEIPT;
export const nothingStarted = (standing: string): string => `Nothing was started: the user has said nothing new. ${standing} ${SAY_NOTHING}`;
export const ONLY_SMALL_TALK = "Nothing was started: the user greeted you or made small talk and asked for no work. Answer that yourself now in a few words.";
export const receiptToSay = (receipt: string): string => `${REPORT} ${receipt}`;
export const ANSWER_FOLLOWS = "If there is an answer to this, it comes later. First do what the next message says.";
export const NOT_LOOKED_UP = "That could not be looked up just now. Say so in one short sentence.";
export const SAY_YOU_ARE_ON_IT = "The user has not heard from you that you are on it. Say so now in a few words.";
export const ENDING = "The call ends now.";

const REPORT = "[Report from your own work]";
const HOW_TO_REPORT = `A message that starts with ${REPORT} is never the user talking: it is what your own work brought back. Do what it says, in the language of the conversation, without mentioning the message.`;

export const FOR_THE_USER_FIRST = "What it leaves for the user to do or decide comes first.";

const REPORT_KIND: Readonly<Record<SayUpdate["kind"], string>> = {
  result: `Tell the user this result now, in your own words and briefly. ${FOR_THE_USER_FIRST}`,
  question: "Ask the user this now and wait for the answer:",
  approval: "Ask the user for this permission now, clearly, and wait for a yes or no:",
  line: "Say this to the user now:",
};

export const NEWS = `${REPORT} Tell the user now, briefly and in your own words, what your work brought back that they have not heard yet. ${FOR_THE_USER_FIRST} If you have told them all of it, do not repeat it.`;
export const STILL_TO_SAY = `${REPORT} Do now what the last messages that began like this asked for, if you have not done it yet.`;
export const landedOf = (result: string): string => `Your own work brought back a result. You know it from now on, also when you are cut off while telling it: ${result}`;
export const cutOffAt = (words: string): string => words ? `The user talked over you. Of what you were saying they heard only: "${words}"` : "The user talked over you before they heard any of what you were saying.";

export const reportOf = ({ kind, full }: Pick<SayUpdate, "kind" | "full">): string => `${REPORT} ${REPORT_KIND[kind]} ${full}`;
export const noteOf = (text: string): string => `[Note to yourself, not the user talking: do not answer it] ${text}`;

export const isOurOwnMessageEchoed = (text: string): boolean => text.trimStart().startsWith(REPORT) || isTypedInChat(text);

const PACE = { slower: "Speak slowly.", normal: "", faster: "Speak fast." } as const;

export function briefOf({ instructions, history, language, likely, speed }: Pick<OpenCall, "instructions" | "history" | "language" | "likely" | "speed">, { functions = true, has = () => functions, quietBy = functions ? KEEP_QUIET.name : null }: { functions?: boolean; has?(tool: string): boolean; quietBy?: string | null } = {}): string {
  const lookUps = LOOK_UPS.filter(({ name }) => has(name));
  return [
    instructions,
    ...(functions ? [HOW_TO_DELEGATE, HOW_TO_REPORT] : []),
    ...(lookUps.length ? [howToLookUp(lookUps)] : []),
    howToKeepQuiet(quietBy),
    howToKeepWishes(has(KEEP_WISHES.name)),
    ...languageBrief({ language, likely }),
    ...(typeof speed === "string" && PACE[speed] ? [PACE[speed]] : []),
    ...(history.length ? ["", "The chat before this call:", ...history.map(({ who, text }) => `${who === "person" ? "User" : "You"}: ${text}`)] : []),
  ].join("\n");
}

export function calledFor(id: string, name: string, args: unknown): Extract<ServiceEvent, { type: "job" | "look-up" | "wishes" | "silence" | "hang-up-asked" }> {
  if (name === END_CALL.name) return { type: "hang-up-asked" };
  if (name === KEEP_QUIET.name) return { type: "silence", silenceId: id };
  if (LOOK_UPS.some((one) => one.name === name)) return { type: "look-up", lookUpId: id, name, args };
  const written = writtenIn(args);
  if (name === KEEP_WISHES.name) return { type: "wishes", wishesId: id, wishes: wishesIn(written) };
  const request = typeof written.request === "string" ? written.request.trim() : "";
  return { type: "job", jobId: id, ...(request ? { writtenTask: request } : {}) };
}

function writtenIn(args: unknown): Record<string, unknown> {
  let parsed = args;
  if (typeof args === "string") {
    try { parsed = JSON.parse(args); }
    catch { return {}; }
  }
  return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
}
