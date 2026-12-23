import { safeOutputLines } from "./harness/live-steps.ts";
import { redactSecretsInText } from "./redact.ts";

const OUTPUT_MAX_CHARS = 16_000;
const OUTPUT_MAX_LINES = 200;
const CUT_SECRET_MARGIN_CHARS = 4_000;
export const OUTPUT_READ_CHARS = OUTPUT_MAX_CHARS + CUT_SECRET_MARGIN_CHARS;

export const safeCommand = (command: string): string => redactSecretsInText(command);

export interface Printed { text: string; startCut: boolean }

export function safeOutput({ text: raw, startCut }: Printed): { text: string; truncated: boolean } {
  const whole = startCut ? raw.slice(partialStart(raw)) : raw;
  const all = safeOutputLines(whole);
  const lines = all.slice(-OUTPUT_MAX_LINES);
  let length = lines.reduce((sum, line) => sum + line.length + 1, -1);
  while (length > OUTPUT_MAX_CHARS && lines.length > 1) length -= lines.shift()!.length + 1;
  const text = lines.join("\n");
  return { text: text.slice(-OUTPUT_MAX_CHARS), truncated: startCut || lines.length < all.length || text.length > OUTPUT_MAX_CHARS };
}

function partialStart(raw: string): number {
  const newline = raw.indexOf("\n");
  return newline === -1 || newline >= CUT_SECRET_MARGIN_CHARS ? CUT_SECRET_MARGIN_CHARS : newline + 1;
}
