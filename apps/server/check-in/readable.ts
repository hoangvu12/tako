import type { CheckInReadArgs } from "../../../packages/shared/check-in.ts";
import type { ArchivedToDo } from "../../../packages/shared/to-do.ts";
import { hasAllWords } from "../memory-entries.ts";
import { toDoInFull } from "../to-do/to-do-lines.ts";
import type { HelperNote } from "./helper-notes.ts";
import { helperNoteText } from "./look-text.ts";

const SHOWN_CHARS = 30_000;

export interface Readable {
  notes(): HelperNote[];
  list(): Promise<ArchivedToDo[]>;
  archive(): Promise<ArchivedToDo[]>;
  timeZone(): string;
  today(): string;
}

export async function readForLook({ what, query = "" }: CheckInReadArgs, from: Readable): Promise<string> {
  const entries = what === "notes" ? from.notes().map((note) => helperNoteText(note, from.timeZone())) : (await from[what]()).map((item) => toDoInFull(item, from.today()));
  const found = entries.filter((entry) => hasAllWords(entry, query));
  if (!found.length) return query.trim() ? `Nothing there has all of these words: ${query}` : "Nothing there.";
  const shown: string[] = [];
  let room = SHOWN_CHARS;
  for (const entry of found) {
    if (shown.length && entry.length > room) break;
    shown.push(entry);
    room -= entry.length;
  }
  return [...shown, ...(shown.length < found.length ? [`${found.length - shown.length} older ones are left out: search with query.`] : [])].join("\n\n");
}
