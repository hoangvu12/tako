import { utf8Prefix } from "../tool-output-file.ts";
import type { OpenAIChatMessage } from "./openai-chat.ts";

export const TURN_RESULTS_BUDGET_BYTES = 48_000;
export const SHORTENED_RESULT_BYTES = 3_000;

export const shortenedNote = (kb: number) =>
  `[earlier tool result shortened to keep this turn small: it was ${kb}KB and you already read it. Use what you took from it; run the tool again only if you need a part not shown here.]`;

function shortened(content: string): string | null {
  let parsed: { ok?: unknown; result?: unknown };
  try { parsed = JSON.parse(content) as typeof parsed; } catch { return null; }
  if (typeof parsed?.result !== "string" || Buffer.byteLength(parsed.result) <= SHORTENED_RESULT_BYTES) return null;
  const kb = Math.ceil(Buffer.byteLength(parsed.result) / 1024);
  return JSON.stringify({ ok: parsed.ok, result: `${utf8Prefix(parsed.result, SHORTENED_RESULT_BYTES)}\n${shortenedNote(kb)}` });
}

export function boundTurnResults(messages: OpenAIChatMessage[], from: number): void {
  const lastCall = messages.findLastIndex((message, index) => index > from && message.role === "assistant" && Boolean(message.tool_calls?.length));
  const results = messages.flatMap((message, index) =>
    index > from && message.role === "tool" && typeof message.content === "string" ? [index] : []);
  const size = (index: number) => Buffer.byteLength(messages[index]!.content as string);
  let total = results.reduce((sum, index) => sum + size(index), 0);
  if (total <= TURN_RESULTS_BUDGET_BYTES) return;
  for (const index of results) {
    if (total <= TURN_RESULTS_BUDGET_BYTES / 2 || index > lastCall) break;
    const cut = shortened(messages[index]!.content as string);
    if (cut === null) continue;
    total -= size(index) - Buffer.byteLength(cut);
    messages[index] = { ...messages[index]!, content: cut };
  }
}
