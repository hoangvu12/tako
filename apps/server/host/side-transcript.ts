import { redactSecretsInText } from "../redact.ts";

export interface TranscriptTool {
  name: string;
  ok?: boolean;
  itemId?: string;
  input?: string;
  output?: string;
  savedOutput?: { file: string };
}

export interface TranscriptRow {
  id: string;
  role: string;
  kind: string;
  text?: string;
  steered?: boolean;
  sideReply?: boolean;
  tool?: TranscriptTool;
}

const CHARS_PER_TOKEN = 4;
export const TRANSCRIPT_BUDGET_CHARS = 100_000 * CHARS_PER_TOKEN;
const RESULT_CHARS = 40_000;
const INPUT_CHARS = 600;
const NOTE_CHARS = 200;
const STUB_BLOCK = 10;
const KEPT_RESULTS = 8;
const STUB = "→ (result left out for room)";
const RUNNING = "→ (still running; its result comes later)";

const oneLine = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}\n[… cut]` : text);

interface Entry { head: string; result?: string }

function entries(rows: readonly TranscriptRow[], name: string, redactedToolResult: (file: string) => string | null): Entry[] {
  const liveFrom = rows.findLastIndex((row) => row.role === "user" && row.kind === "text" && !row.steered);
  return rows.flatMap((row, index): Entry[] => {
    if (row.kind === "text" && row.text?.trim() && (row.role === "user" || row.role === "bot") && !row.sideReply) {
      return [{ head: `${row.role === "user" ? "Person" : name}: ${redactSecretsInText(row.text.trim())}` }];
    }
    const tool = row.kind === "activity" ? row.tool : undefined;
    if (!tool) return [];
    if (!tool.itemId) return [{ head: `(${oneLine(redactSecretsInText(tool.name), NOTE_CHARS)})` }];
    const input = tool.input ? ` ${oneLine(redactSecretsInText(tool.input), INPUT_CHARS)}` : "";
    const whole = tool.savedOutput ? redactedToolResult(tool.savedOutput.file) : null;
    const output = whole ?? tool.output;
    const head = `[step: ${tool.name}]${input}`;
    if (output === undefined) return [{ head: `${head}\n${tool.ok === undefined ? (index > liveFrom ? RUNNING : "→ (no result)") : tool.ok ? "→ (done)" : "→ (failed)"}` }];
    return [{ head, result: `→ ${tool.ok === false ? "failed: " : ""}${cut(redactSecretsInText(output.trim()), RESULT_CHARS)}` }];
  });
}

const render = (list: readonly Entry[], stubbed: number): string => {
  let seen = 0;
  return list.map((entry) => {
    if (entry.result === undefined) return entry.head;
    seen += 1;
    return `${entry.head}\n${seen <= stubbed ? STUB : entry.result}`;
  }).join("\n");
};

export function sideTranscript(rows: readonly TranscriptRow[], name: string, redactedToolResult: (file: string) => string | null, budget = TRANSCRIPT_BUDGET_CHARS): string {
  const list = entries(rows, name, redactedToolResult);
  const results = list.filter((entry) => entry.result !== undefined).length;
  const stubbable = Math.max(0, results - KEPT_RESULTS);
  let stubbed = 0;
  let text = render(list, stubbed);
  while (text.length > budget && stubbed < stubbable) {
    stubbed = Math.min(stubbable, stubbed + STUB_BLOCK);
    text = render(list, stubbed);
  }
  return text.length > budget ? `[… earlier conversation left out]\n${text.slice(text.length - budget)}` : text;
}
