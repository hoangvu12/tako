import { z } from "zod";

import { DISTILL_CHUNK_CHARS } from "../../packages/shared/memory-distill.ts";
import { importMemoryText } from "./memory-library-import.ts";
import { memoryDate, memoryEntry } from "./workspace.ts";

const MAX_IMPORT_CHUNKS = 10;

export const importDistillBody = z.object({
  from: z.string().trim().min(1).max(60),
  chunks: z.array(z.string().min(1).max(DISTILL_CHUNK_CHARS + 200)).min(1).max(MAX_IMPORT_CHUNKS),
}).strict();

function importedTopic(from: string): string {
  return `imported-${from.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "notes"}.md`;
}

const isHeadingOrLabel = (line: string) => line.startsWith("#") || line.endsWith(":");
const notesOf = (chunk: string) => chunk.split(/\r?\n/)
  .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim())
  .filter((line) => line && !isHeadingOrLabel(line));

export function keepImported(botId: string, from: string, chunks: readonly string[]): number {
  const notes = [...new Set(chunks.flatMap(notesOf))];
  if (!notes.length) return 0;
  const head = `---\ntitle: From ${from}\ndescription: Notes imported from ${from}, as it kept them.\n---\n`;
  const source = `${from} import, unverified`;
  return importMemoryText(botId, `memory/${importedTopic(from)}`, `${head}\n${notes.map((note) => memoryEntry(note, { source })).join("\n")}\n`, memoryDate());
}
