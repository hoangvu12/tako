import type { OpenCall, SayUpdate } from "./contract.ts";
import { languageBrief } from "./languages.ts";

export const DELEGATE = {
  name: "delegate",
  description: "Give something to your own work, the side of you that has the tools, files and memory: a new task, more detail for one, a correction, a stop, or the user's answer to a question. Call it every time the user says something that is for your work, never for small talk. Returns at once; the result reaches you later.",
  parameters: {
    type: "object",
    properties: {
      request: {
        type: "string",
        description: "The task as you would write it to someone who did not hear the call: what to do, with every name, number and detail from earlier that it needs, in the user's language. To stop the work, only the word stop. For an answer, only the answer, and an option exactly as it was listed.",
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

const TYPED = "[Typed in the chat]";
export const HOW_TO_DELEGATE = [
  "To delegate, call the function delegate before you say that you are on it: only the call starts the work. To hang up when the user asks for it, call the function end_call.",
  "Your work does not hear the call. All it gets is the request you write, so write the whole task yourself, in the user's language: what is wanted, and every name, number and detail from earlier that it needs. Write what the user means, not the words as they came in; when you could not make out something that matters, ask before you delegate.",
  "Call delegate again each time there is more: a second task, a detail, a correction, an answer. When the user wants the work stopped, the request is only the word stop.",
  `A message that starts with ${TYPED} is what the user typed during the call. Answer it aloud. What they typed goes along with the next request by itself, letter for letter, so call it "the link below" or "the text below" in the request instead of copying it, and never read a link aloud.`,
].join("\n");
export const RECEIPT = "You are on it now. Tell the user so in a few words and go on with the conversation. The result is not known yet.";
export const ENDING = "The call ends now.";

const REPORT = "[Report from your own work]";
const HOW_TO_REPORT = `A message that starts with ${REPORT} is never the user talking: it is what your own work brought back. Do what it says, in the language of the conversation, without mentioning the message.`;

const REPORT_KIND: Readonly<Record<SayUpdate["kind"], string>> = {
  result: "Tell the user this result now, in your own words and briefly:",
  question: "Ask the user this now and wait for the answer:",
  approval: "Ask the user for this permission now, clearly, and wait for a yes or no:",
  line: "Say this to the user now:",
};

export const reportOf = ({ kind, full }: Pick<SayUpdate, "kind" | "full">): string => `${REPORT} ${REPORT_KIND[kind]} ${full}`;
export const noteOf = (text: string): string => `[Note to yourself, not the user talking: do not answer it] ${text}`;

const TYPED_CHARS = 1_500;
const ATTACHMENT = /<attached-(file|image|zip)\b[^>]*\/>/g;
/** What the voice gets of a typed message: it cannot open a file, and a service takes only so much text at once. */
export const typedForVoice = (text: string): string => text
  .replace(ATTACHMENT, (_tag, kind) => kind === "image" ? "(a picture that only your work can see)" : "(a file that only your work can open)")
  .slice(0, TYPED_CHARS);
export const typedOf = (text: string): string => `${TYPED} ${text}`;
/** A service may give back what it was sent as if the person had said it. */
export const wasSent = (text: string): boolean => [REPORT, TYPED].some((mark) => text.trimStart().startsWith(mark));

const PACE = { slower: "Speak slowly.", normal: "", faster: "Speak fast." } as const;

export function briefOf({ instructions, history, language, likely, speed }: Pick<OpenCall, "instructions" | "history" | "language" | "likely" | "speed">, { functions = true }: { functions?: boolean } = {}): string {
  return [
    instructions,
    ...(functions ? [HOW_TO_DELEGATE, HOW_TO_REPORT] : []),
    ...languageBrief({ language, likely }),
    ...(typeof speed === "string" && PACE[speed] ? [PACE[speed]] : []),
    ...(history.length ? ["", "The chat before this call:", ...history.map(({ who, text }) => `${who === "person" ? "User" : "You"}: ${text}`)] : []),
  ].join("\n");
}

export function requestIn(args: unknown): string | undefined {
  let parsed = args;
  if (typeof args === "string") {
    try { parsed = JSON.parse(args); }
    catch { return undefined; }
  }
  const request = parsed && typeof parsed === "object" ? (parsed as { request?: unknown }).request : undefined;
  return typeof request === "string" && request.trim() ? request.trim() : undefined;
}
