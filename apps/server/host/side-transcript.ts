import { compactionCut, latestCompaction, type CompactionRecord } from "../context-rebuild.ts";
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
  compaction?: CompactionRecord;
}

const INPUT_CHARS = 600;
const NOTE_CHARS = 200;
const STUB_BLOCK = 10;
const KEPT_RESULTS = 8;
const STUB = "→ (result left out for room)";
const RUNNING = "→ (still running; its result comes later)";
const CUT_MARK = "\n[… cut]";
const LEFT_OUT = "[… earlier conversation left out]\n";

const oneLine = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

export interface SavedResults {
  bytes(file: string): number | null;
  redactedText(file: string): string | null;
}

interface Entry { head: string; result?: { size: number; text: () => string } }

export function sinceCompaction(rows: readonly TranscriptRow[]): { summary?: string; rows: readonly TranscriptRow[] } {
  const record = latestCompaction(rows);
  const cut = compactionCut(rows, record);
  if (!record || cut === 0) return { rows };
  const summary = record.cleared ? undefined : record.fresh ? "(A fresh session started here; the earlier messages are left out.)" : `(Summary of the earlier conversation: ${redactSecretsInText(record.summary)})`;
  return { ...(summary ? { summary } : {}), rows: rows.slice(cut) };
}

function entries(rows: readonly TranscriptRow[], name: string, saved: SavedResults): Entry[] {
  const replayed = sinceCompaction(rows);
  const liveFrom = replayed.rows.findLastIndex((row) => row.role === "user" && row.kind === "text" && !row.steered);
  const list = replayed.rows.flatMap((row, index): Entry[] => {
    if (row.kind === "text" && row.text?.trim() && (row.role === "user" || row.role === "bot") && !row.sideReply) {
      return [{ head: `${row.role === "user" ? "Person" : name}: ${redactSecretsInText(row.text.trim())}` }];
    }
    const tool = row.kind === "activity" ? row.tool : undefined;
    if (!tool) return [];
    if (!tool.itemId) return [{ head: `(${oneLine(redactSecretsInText(tool.name), NOTE_CHARS)})` }];
    const input = tool.input ? ` ${oneLine(redactSecretsInText(tool.input), INPUT_CHARS)}` : "";
    const head = `[step: ${redactSecretsInText(tool.name)}]${input}`;
    const file = tool.savedOutput?.file;
    const savedBytes = file ? saved.bytes(file) : null;
    if (tool.output === undefined && savedBytes === null) return [{ head: `${head}\n${tool.ok === undefined ? (index > liveFrom ? RUNNING : "→ (no result)") : tool.ok ? "→ (done)" : "→ (failed)"}` }];
    const prefix = `→ ${tool.ok === false ? "failed: " : ""}`;
    const text = () => `${prefix}${redactSecretsInText(((file && savedBytes !== null ? saved.redactedText(file) : null) ?? tool.output ?? "").trim())}`;
    return [{ head, result: { size: prefix.length + (savedBytes ?? tool.output?.length ?? 0), text } }];
  });
  return replayed.summary ? [{ head: replayed.summary }, ...list] : list;
}

function fairShareCap(lengths: readonly number[], room: number): number {
  const sorted = [...lengths].sort((a, b) => a - b);
  let left = room;
  for (const [index, length] of sorted.entries()) {
    const share = Math.floor(left / (sorted.length - index));
    if (length > share) return share;
    left -= length;
  }
  return Infinity;
}

function stubbedCount(sizes: readonly number[], fixed: number, budget: number): number {
  const stubbable = Math.max(0, sizes.length - KEPT_RESULTS);
  let used = fixed;
  for (let k = sizes.length - 1; k >= 0; k -= 1) {
    used += sizes[k]! - STUB.length;
    if (k < stubbable && used > budget) return Math.min(stubbable, Math.ceil((k + 1) / STUB_BLOCK) * STUB_BLOCK);
  }
  return 0;
}

export function sideTranscript(rows: readonly TranscriptRow[], name: string, saved: SavedResults, budget: number): string {
  const list = entries(rows, name, saved);
  const results = list.flatMap((entry, index) => (entry.result ? [index] : []));
  const withStubs = list.reduce((sum, entry) => sum + entry.head.length + 1 + (entry.result ? STUB.length + 1 : 0), 0);
  const stubbed = stubbedCount(results.map((index) => list[index]!.result!.size), withStubs, budget);
  const kept = results.slice(stubbed).map((index) => [index, list[index]!.result!.text()] as const);
  const room = budget - (withStubs - kept.length * STUB.length);
  const total = kept.reduce((sum, [, text]) => sum + text.length, 0);
  const cap = total > room ? Math.max(0, fairShareCap(kept.map(([, text]) => text.length), room) - CUT_MARK.length) : Infinity;
  const resultText = new Map(kept.map(([index, text]) => [index, text.length > cap ? `${text.slice(0, cap)}${CUT_MARK}` : text]));
  const text = list.map((entry, index) => (entry.result ? `${entry.head}\n${resultText.get(index) ?? STUB}` : entry.head)).join("\n");
  return text.length > budget ? `${LEFT_OUT}${text.slice(text.length - Math.max(0, budget - LEFT_OUT.length))}` : text;
}
