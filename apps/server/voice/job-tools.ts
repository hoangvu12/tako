import type { OpenCall, SayUpdate } from "./contract.ts";

export const DELEGATE = {
  name: "delegate",
  description: "Hand work, a question or an answer over to your own tools, files and memory. Returns at once; the result reaches you later.",
  parameters: { type: "object", properties: { request: { type: "string", description: "What the user wants, in their own words" } }, required: ["request"] },
} as const;
export const END_CALL = {
  name: "end_call",
  description: "End the call. Only when the user clearly asks to hang up.",
  parameters: { type: "object", properties: {} },
} as const;

export const HOW_TO_DELEGATE = "To delegate, call the function delegate. To hang up when the user asks for it, call the function end_call.";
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

/** For a service that can only be made to speak by a message in the user's place. */
export const reportOf = ({ kind, full }: Pick<SayUpdate, "kind" | "full">): string => `${REPORT} ${REPORT_KIND[kind]} ${full}`;
export const noteOf = (text: string): string => `[Note to yourself, not the user talking: do not answer it] ${text}`;
export const isReport = (text: string): boolean => text.trimStart().startsWith(REPORT);

const PACE = { slower: "Speak slowly.", normal: "", faster: "Speak fast." } as const;

/** The whole brief, for a service that takes the chat so far, the language and the pace only as text. */
export function briefOf({ instructions, history, language, speed }: Pick<OpenCall, "instructions" | "history" | "language" | "speed">, { functions = true }: { functions?: boolean } = {}): string {
  return [
    instructions,
    ...(functions ? [HOW_TO_DELEGATE, HOW_TO_REPORT] : []),
    ...(language === "auto" ? [] : [`The user speaks the language with the code ${language}. Speak it too.`]),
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
