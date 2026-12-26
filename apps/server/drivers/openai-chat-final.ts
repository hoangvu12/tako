import { ChatProtocolError } from "./openai-chat-protocol.ts";

const RETRY_ONCE = new Set(["empty_reply", "stream_cut", "tool_call_malformed", "tools_unavailable", "no_choice", "no_completion"]);

const NUDGE = "Your last reply came back empty. Answer the person's last message now, in plain words.";
const NUDGE_NO_TOOLS = "No tools are available in this turn. Answer the person's last message now, in plain words, without calling a tool.";

export const CUT_OFF_NOTE = "[Tako app: your last reply was cut off at the output limit before it finished. Continue exactly where it stopped, without repeating anything already sent; if it stopped inside a table or list, start again from the cut row or item. Keep the rest short enough to finish this time.]";
export const MAX_CUT_CONTINUES = 2;

export const continuesCut = (reply: string, finishReason: string | null, continued: number): boolean =>
  finishReason === "length" && !!reply.trim() && continued < MAX_CUT_CONTINUES;

const AGAIN ="Try again, or switch this bot to another model.";
const SAID = {
  empty_reply: `The model sent back an empty reply, so it said nothing. ${AGAIN}`,
  stream_cut: `The model's reply stream closed before it finished. ${AGAIN}`,
  tool_call_malformed: `The model sent a broken tool call, so nothing ran. ${AGAIN}`,
  tools_unavailable: `The model kept calling tools in a chat that has none, so it said nothing. ${AGAIN}`,
  reasoning_leak: `The model sent its working notes instead of a reply. ${AGAIN}`,
} as const;

export function noReplyError(code: keyof typeof SAID): ChatProtocolError {
  return new ChatProtocolError(SAID[code], code === "empty_reply" ? "no_reply:empty_reply" : code);
}

export function unfinishedReply(reply: string, finishReason: string | null): ChatProtocolError | null {
  if (!reply.trim()) {
    if (finishReason === "length") return new ChatProtocolError("The model spent its whole output allowance before it wrote a reply (finish_reason: length). Ask for a shorter answer, or switch this bot to another model.", "finish_length");
    if (finishReason === "content_filter") return contentFiltered();
    return noReplyError("empty_reply");
  }
  if (!finishReason || finishReason === "stop") return null;
  if (finishReason === "length") return new ChatProtocolError("The model's reply hit its output allowance before it finished (finish_reason: length). Ask it to continue, or ask for a shorter answer.", "finish_length");
  if (finishReason === "content_filter") return contentFiltered();
  const reason = /^[a-z][a-z0-9_]{0,30}$/.test(finishReason) ? finishReason : "other";
  return new ChatProtocolError(`The model stopped before it finished this reply (finish_reason: ${reason}). ${AGAIN}`, `finish_${reason}`);
}

const contentFiltered = () => new ChatProtocolError("The provider's content filter blocked this reply (finish_reason: content_filter). Reword the request, or switch this bot to another model.", "finish_content_filter");

const FINALIZE = "Your tools have finished and you wrote no reply. Without calling another tool, write your final answer now from what they returned.";
const FINALIZE_FAILED = " A step failed: say plainly what failed, what you did not do, and what would get it done.";

export function nudgeOnce(error: unknown, retried: boolean, after?: { toolsRan: number; failed: boolean }): string | null {
  if (retried || !(error instanceof ChatProtocolError) || !error.code || !RETRY_ONCE.has(error.code.replace(/^no_reply:/, ""))) return null;
  if (error.code === "tools_unavailable") return NUDGE_NO_TOOLS;
  return after?.toolsRan ? FINALIZE + (after.failed ? FINALIZE_FAILED : "") : NUDGE;
}

export const failureCodeOf = (error: unknown): string | undefined => error instanceof ChatProtocolError ? error.code : undefined;

export function inPlainWords(error: unknown): unknown {
  const code = failureCodeOf(error)?.replace(/^no_reply:/, "");
  return code && Object.hasOwn(SAID, code) ? noReplyError(code as keyof typeof SAID) : error;
}

export const STEP_LIMIT_NOTE = "[Tako app: this reply has used all of its steps, so no more tools can run in it. Do not call a tool. Write your final answer to the person now: what you did and found, anything that failed, and what is still left, so they can ask you to carry on.]";

export function stepLimitSummary(steps: readonly { title: string; ok: boolean }[]): string {
  const failed = steps.filter((step) => !step.ok).length;
  const last: string[] = [];
  for (let index = steps.length - 1; index >= 0 && last.length < 3; index--) {
    const title = steps[index]!.title.trim();
    if (title && !last.includes(title)) last.unshift(title);
  }
  const ran = steps.length === 1 ? "1 step" : `${steps.length} steps`;
  return [
    "I reached the step limit for one reply before I finished, so I stopped here.",
    steps.length ? `I ran ${ran}${failed ? ` (${failed} failed)` : ""}${last.length ? `, the last ones: ${last.join(", ")}` : ""}.` : "",
    "What already ran stays done. Ask me to carry on and I'll pick up from there without redoing it.",
  ].filter(Boolean).join(" ");
}
