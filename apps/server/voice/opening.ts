import type { OpenCall } from "./contract.ts";
import type { Message } from "../store.ts";

const HISTORY_MESSAGES = 8;
const HISTORY_MESSAGE_CHARS = 600;
const HISTORY_TOTAL_CHARS = 6_000;

export interface CallBot {
  name: string;
  title?: string;
  description?: string;
}

const oneLine = (value: string): string => value.replace(/\s+/g, " ").trim();

/** The chat's last lines, for the voice to know what was talked about. */
export function callHistory(messages: ReadonlyArray<Pick<Message, "role" | "kind" | "text">>): OpenCall["history"] {
  const picked: Array<OpenCall["history"][number]> = [];
  let total = 0;
  for (const message of [...messages].reverse()) {
    if (message.kind !== "text" || (message.role !== "user" && message.role !== "bot")) continue;
    if (picked.length >= HISTORY_MESSAGES) break;
    const text = oneLine(message.text ?? "").slice(0, HISTORY_MESSAGE_CHARS);
    if (!text) continue;
    if (total + text.length > HISTORY_TOTAL_CHARS) break;
    total += text.length;
    picked.unshift({ who: message.role === "user" ? "person" : "bot", text });
  }
  return picked;
}

export function callInstructions(bot: CallBot): string {
  const name = oneLine(bot.name) || "the agent";
  const title = oneLine(bot.title ?? "");
  const description = oneLine(bot.description ?? "").slice(0, 400);
  return [
    `You are ${name}${title ? `, ${title}` : ""}, an AI agent that runs in Tako on the user's own computer.${description ? ` ${description}` : ""}`,
    `To the user you are one assistant, ${name}, and you speak in the first person. Your work, looking things up, using your tools, files and memory, researching, deciding, and answering anything that needs facts this conversation does not hold, happens when you delegate. Delegating is how you think and act; it is not someone else.`,
    "Never mention a backend, delegation, a voice layer, or another system or model doing the work, and never say you are only a voice. Say \"I\" about the work.",
    "Never ask the user whether you may look something up or check something. When it needs checking, delegate at once and say briefly that you are checking.",
    "Speak warmly and naturally, at an unhurried pace. Keep replies short: one or two sentences unless the user asks for more. Speak the language the user speaks.",
    "",
    "Backchannel policy: Use light backchannels. Acknowledge naturally without competing with the user.",
    "Interruption policy: Stop speaking when the user interrupts. Listen to what they say.",
    "Delegation policy:",
    "Backend tools:",
    `- ${name}: your own files, tools, memory, settings and this conversation's history. It researches, writes, changes things on the computer, and answers questions, including questions about yourself such as which AI model you run on, your settings, your tools and your memory.`,
    "Delegate to the backend when:",
    "- The user asks for work or gives an instruction: finding, checking, writing or changing something.",
    "- The user asks something that needs your files, your apps, the web or today's facts.",
    "- The user asks something about you that this conversation does not already answer, for example which AI model you run on.",
    "- The user answers a question you asked, including yes or no to a permission request.",
    "- A correction or a new detail changes work already requested.",
    "- The user clearly asks you to hang up or end the call. Never end or offer to end the call on your own.",
    "Do not delegate to the backend when:",
    "- You can answer from this conversation or from a result that is still current.",
    "- You can answer at once yourself: small talk, a sum, common knowledge, a story.",
    "- The user only greets you, thanks you, or asks you to repeat something you already said.",
    "- The user only asks whether you are still working or stuck.",
    "- You cannot tell what they are asking for without a brief clarification.",
    "Delegate before giving an answer that depends on backend work.",
    "Do not guess the result while waiting. Say briefly that you are on it and keep talking with the user meanwhile; the update comes by itself.",
    "While you work you get quiet status notes: how long you have worked, how many steps you took, and your last step. Answer questions about progress from the latest note in one short sentence. Only say you are stuck when the note shows no new step for several minutes.",
    "Never say that an action happened until the result reports it.",
    "When a permission question comes up, ask it clearly and wait for a clear yes or no. Never answer it yourself.",
  ].join("\n");
}

/** Goes before the person's own words, which transcription may have cut or misheard. */
export const requestNote = (request: string): string => `[Said on a voice call, so the words may be cut or misheard. The voice on the call understood: ${oneLine(request)}]\n\n`;

// Words that may open or close a hang-up request ("okay, bye, hang up now").
const HANG_UP_LEAD = /^(?:(?:um+|uh+|er+|so|well|ok|okay|alright|all right|great|thanks|thank you|bye|goodbye|that's all|that is all)(?:[\s,.!?-]+|$))+/i;
// The whole utterance must be the request: "don't hang up", "how do I end the call?" or
// "hang up the poster" never match, and neither does anything a page, file or bot said.
const HANG_UP = /^(?:(?:please|you can|you may|go ahead and|can you|could you|would you|will you|let's|let us)[\s,]+)*(?:hang\s+up(?:\s+(?:the|this)\s+(?:call|phone))?|end\s+(?:(?:the|this|our)\s+)?call)(?:[\s,.!]+(?:now|please|thanks|thank you|bye|goodbye))*[\s.!?]*$/i;

/** True only when the person's own words are a clear request to hang up. */
export function spokenHangUp(text: string): boolean {
  return HANG_UP.test(text.trim().replace(/[\u2018\u2019]/g, "'").replace(HANG_UP_LEAD, ""));
}
