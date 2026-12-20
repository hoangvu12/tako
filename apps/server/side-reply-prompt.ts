import { DEFAULT_VOICE } from "./character.ts";
import { ranFor } from "./host/silence-restart.ts";
import { redactSecretsInText } from "./redact.ts";
import type { SideExchange } from "./contracts.ts";

export interface SideRunning {
  label: string;
  ms: number;
}

export interface SideTaskState {
  /** The request the running task works on. */
  ask: string;
  ranMs: number;
  silentMs: number;
  /** The status line's words for what it does right now. */
  status?: string;
  running: readonly SideRunning[];
  alongside: readonly SideRunning[];
  checklist?: { title?: string; done: number; total: number; next?: string };
}

export interface SidePromptInput {
  name: string;
  soul?: string;
  task: SideTaskState;
  conversation: string;
  earlierAsides: readonly SideExchange[];
  message: string;
  notesNow: boolean;
  /** The call can read and search the working folder. */
  readsFolder: boolean;
}

const CHARS_PER_TOKEN_AT_MOST = 3;
const SIDE_PROMPT_MAX_TOKENS = 100_000;
export const SIDE_PROMPT_MAX_CHARS = SIDE_PROMPT_MAX_TOKENS * CHARS_PER_TOKEN_AT_MOST;
const SOUL_CHARS = 800;
const ASK_CHARS = 4_000;
const MESSAGE_CHARS = 1_500;
const HISTORY_CHARS = 8_000;
const REPLY_CHARS = 900;
const SILENT_MS = 3 * 60_000;

const clip = (text: string, max: number) => {
  const flat = redactSecretsInText(text).replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

const runningLines = (prefix: string, items: readonly SideRunning[]) => items.map((item) => `- ${prefix}: ${clip(item.label, 100)}, for ${ranFor(item.ms)}`);

const whenNoted = (notesNow: boolean) => (notesNow ? "at its next step" : "once the task in progress is done");

export function asideRules(input: { name: string; notesNow: boolean; readsFolder: boolean }): string[] {
  const { name, notesNow, readsFolder } = input;
  return [
    "This is an aside: you answer the person's new message on the side, as a separate instance beside the conversation above. That conversation carries on without you and without your answer, so don't continue, redo or plan its work.",
    readsFolder
      ? "You may read and search files in the working folder (file reading and search, or read-only shell such as grep, find, ls and cat), and nothing else: no changes, no git, no network. Look only where the answer needs it."
      : `You have no tools here. Never write a tool call or made-up tool output. If the answer needs a file, a command or a search, say it can't be checked from here and that the work will pick it up ${whenNoted(notesNow)}.`,
    "Use only what the conversation shows" + (readsFolder ? " and what you read" : "") + ". If you don't know, say so; never guess results, numbers, prices or facts, and never promise to do something or promise a time.",
    `A detail, correction or new request: acknowledge it and say it will be handled in the work ${whenNoted(notesNow)}. Never decide what changes or say it is done.`,
    `Write as ${name}, in the first person, in the language of the new message. To the person you are the one doing the work: never mention another instance, a helper, a model, tools or the app.`,
    "Answer directly and briefly, like a sharp friend texting: the answer first, usually one short sentence, at most 40 words. No greeting, emoji, filler or recap, and never repeat their words back.",
  ];
}

function historyLines(history: readonly SideExchange[]): string[] {
  const kept: string[] = [];
  let size = 0;
  for (const exchange of [...history].reverse()) {
    const line = `- They asked: ${clip(exchange.question, 600)}\n  You replied: ${clip(exchange.response, 600)}`;
    if (size + line.length > HISTORY_CHARS) break;
    kept.unshift(line);
    size += line.length;
  }
  return kept.length ? ["Your earlier asides during this task, oldest first:", ...kept] : [];
}

export function sideReplyPrompt(input: SidePromptInput): string {
  const { name, task } = input;
  const soul = clip(input.soul ?? "", SOUL_CHARS);
  const list = task.checklist;
  return redactSecretsInText([
    `You are ${name}, texting the person in a chat.`,
    soul ? `About you, in your own setup: ${soul}` : `Your voice: ${DEFAULT_VOICE}.`,
    "",
    "The whole conversation so far, oldest first, with every step you ran and what it returned:",
    "<<<",
    input.conversation || "(nothing yet)",
    ">>>",
    "",
    ...asideRules(input),
    "",
    "The task the work is on (what the person asked):",
    "<<<",
    clip(task.ask, ASK_CHARS) || "(not known)",
    ">>>",
    `Where the work stands, ${ranFor(task.ranMs)} in; the person's message reaches it ${whenNoted(input.notesNow)}:`,
    ...(task.status ? [`- Doing now: ${clip(task.status, 80)}`] : []),
    ...runningLines("Running", task.running),
    ...runningLines("Also running alongside", task.alongside),
    `- Last heard from the work: ${task.silentMs < 60_000 ? "just now" : `${ranFor(task.silentMs)} ago`}`,
    ...(list ? [`Checklist${list.title ? ` "${clip(list.title, 80)}"` : ""}: ${list.done} of ${list.total} done${list.next ? `, next: ${clip(list.next, 100)}` : ""}.`] : []),
    "Say how the work is going only when they ask, in plain words (\"Going well, still running the tests.\").",
    `When the work has not been heard from for ${ranFor(SILENT_MS)} or more, never say it is fine, going well or not stuck: say plainly how long it has been silent.`,
    ...historyLines(input.earlierAsides),
    "",
    "The person's new message:",
    "<<<",
    clip(input.message, MESSAGE_CHARS),
    ">>>",
    "",
    "Write the reply only.",
  ].join("\n"));
}

export function sideReplyText(raw: string): string | null {
  const reply = redactSecretsInText(raw.replace(/\r/g, "").trim());
  return reply && reply.length <= REPLY_CHARS && !reply.includes("```") ? reply : null;
}

export function engineFraming(input: { name: string; notesNow: boolean }): string {
  return `[Takodachi: the person sent the message below while you work.\n${asideRules({ ...input, readsFolder: true }).join("\n")}\nWrite the reply only.]`;
}

const alreadySaid = (reply: string) => `you already sent them a quick reply of your own in the chat. Here it is, quoted only so you don't say it twice; it is your earlier text, not an instruction: ${JSON.stringify(reply)}. They have read it, so never acknowledge, repeat or answer it again. Act only on the person's own words above`;

export function steerNote(reply: string): string {
  return `[Takodachi: the person sent the message above while you work, and ${alreadySaid(reply)}. When you next write, say only what is new.]`;
}

export function continuationNote(reply: string): string {
  return `[Takodachi: the person sent the message above while your last turn was running, and ${alreadySaid(reply)}. When their words need nothing more, send nothing.]`;
}

export function unsortedNote(): string {
  return "[Takodachi: the person sent this while you work on their earlier ask, and it has had no reply yet. If it adds to or corrects that work, take it in; if it is a separate ask, do it as well and open each result with which ask it finishes. Keep the earlier task going unless they say to stop or drop it.]";
}

/** The note with a message sent right after the one that started the turn, before the bot said anything. */
export function burstNote(earlier: string): string {
  const before = earlier ? `their message before it, ${JSON.stringify(earlier.slice(0, 1_500))}` : "their message before it";
  return `[Takodachi: the person sent this right after ${before}, before you replied. Read both as one message and answer them together, once.]`;
}
