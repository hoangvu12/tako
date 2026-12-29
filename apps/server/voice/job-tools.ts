import type { OpenCall, SayUpdate, ServiceEvent } from "./contract.ts";
import { languageBrief } from "./languages.ts";
import type { CallTool } from "./look-ups/contract.ts";
import { HOW_TO_TAKE_TYPED, isTypedInChat } from "./typed-in-chat.ts";
import { howToKeepWishes, KEEP_WISHES, wishesIn } from "./wishes.ts";

export interface CalledJob { id: string; request: string | undefined; calledAt: number; isTaken: boolean }

export const DELEGATE = {
  name: "delegate",
  description: "Do a job yourself, in the background, with your computer, files, web, apps and memory. Only the call starts it. Also for a change to a running job, a stop, and the user's answer to a question that came up in it. Never for a greeting, thanks or other talk you can hold yourself. Returns at once; the result reaches you later.",
  parameters: {
    type: "object",
    properties: {
      request: {
        type: "string",
        description: "The job in your own words, in the user's language, for a reader who did not hear the call: what to do or find out, and what to come back with. Keep every limit and every \"do not\" the user gave. At most 8000 characters. To stop only the work you are doing yourself, just the word stop; to stop another bot or one job, who and what. For an answer, only the answer, and an option exactly as it was listed.",
      },
    },
    required: ["request"],
  },
} as const;
export const LOOK_UP = {
  name: "look_up",
  description: "Look something up yourself, with one of the look-ups your instructions list. It changes nothing.",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string", description: "The look-up's name, exactly as listed." },
      input: { type: "string", description: "Its fields as a JSON object." },
    },
    required: ["name"],
  },
} as const satisfies CallTool;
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

export const callTools = (lookUps: readonly CallTool[]): readonly CallTool[] => [DELEGATE, ...lookUps, KEEP_WISHES, KEEP_QUIET, END_CALL];

const HOW_TO_LOOK_UP = [
  "You can look things up yourself with your other functions, and that is the fast way to an answer: delegate a question only when they do not hold it. Everything that does, changes, starts or sends something goes to delegate.",
  "The user's words reach you through speech recognition, and names in them are often wrong: look up a name you do not know before you use it.",
].join("\n");
const howToKeepQuiet = (by: string | null): string =>
  `Not everything you hear is for you. When the user talks to someone else or thinks aloud, when there is only noise, or when you have just said what you are doing and nothing is new, ${by ? `call the function ${by} and say nothing before or after it` : "stay silent"}. When the user asked you something, or has not heard a result or a question from your work yet, speak.`;
const HOW_TO_DELEGATE = [
  "The user hears silence until you speak. So before you look something up or delegate, say one short sentence that fits, and call the function right after it, in the same reply: only the call starts anything. To hang up when the user asks for it, call the function end_call.",
  "While you do a job you do not hear the call. All you have then is the request you wrote, so write the job itself, in the user's language: what to do or find out, what to come back with, every name, number and detail it needs, and every limit the user set. Write what the user means, not the sentence as it came in. Use their exact words only where the wording is part of the job: a name, a search phrase, a message to send. No recap of the conversation, and no steps nobody asked for.",
  "A correction or a new detail for a running job goes through delegate too. It is the same job, changed: never say that something new started. The request is only the word stop when the user means just the work you are doing yourself.",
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

export function briefOf({ instructions, history, language, likely, speed, lookUps }: Pick<OpenCall, "instructions" | "history" | "language" | "likely" | "speed" | "lookUps">, { functions = true, looksUp = functions && lookUps.length > 0, keepsWishes = functions, quietBy = functions ? KEEP_QUIET.name : null }: { functions?: boolean; looksUp?: boolean; keepsWishes?: boolean; quietBy?: string | null } = {}): string {
  return [
    instructions,
    ...(functions ? [HOW_TO_DELEGATE, HOW_TO_REPORT] : []),
    ...(looksUp ? [HOW_TO_LOOK_UP] : []),
    howToKeepQuiet(quietBy),
    howToKeepWishes(keepsWishes),
    ...languageBrief({ language, likely }),
    ...(typeof speed === "string" && PACE[speed] ? [PACE[speed]] : []),
    ...(history.length ? ["", "The chat before this call:", ...history.map(({ who, text }) => `${who === "person" ? "User" : "You"}: ${text}`)] : []),
  ].join("\n");
}

export function calledFor(id: string, name: string, args: unknown): Extract<ServiceEvent, { type: "job" | "look-up" | "wishes" | "silence" | "hang-up-asked" }> {
  if (name === END_CALL.name) return { type: "hang-up-asked" };
  if (name === KEEP_QUIET.name) return { type: "silence", silenceId: id };
  if (name === KEEP_WISHES.name) return { type: "wishes", wishesId: id, wishes: wishesIn(writtenIn(args)) };
  const written = writtenIn(args);
  if (name === LOOK_UP.name) return { type: "look-up", lookUpId: id, name: String(written.name), args: written.input };
  if (name !== DELEGATE.name) return { type: "look-up", lookUpId: id, name, args };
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
