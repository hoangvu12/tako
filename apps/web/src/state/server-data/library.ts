import { useEffect, useRef } from "react";

import { useSettledText } from "@/lib/use-settled-text";
import { filterOf, wordsToSearch, type SentFilter, type SentPin, type SentThing, type SentThings } from "../../../../../packages/shared/sent-things";
import { snapshotArrays } from "../api";
import type { Bot } from "../store";
import { useChanges } from "./changes";
import type { Read } from "./read";
import { useReadAhead } from "./read-ahead";
import { useRead } from "./use-read";

const PIECE = 60;
const TYPING_PAUSE_MS = 120;
const pathOf = (botId: string) => `/api/bots/${encodeURIComponent(botId)}/sent`;

export interface LibraryLook { filter: SentFilter; typed: string; pieces: number }
export const WHOLE_LIBRARY: LibraryLook = { filter: "all", typed: "", pieces: 1 };

const thingsOf = (botId: string, { filter, typed, pieces }: LibraryLook): Read<SentThings> => ({
  path: `${pathOf(botId)}?${new URLSearchParams({ filter, ...(typed ? { q: typed } : {}), limit: String(pieces * PIECE) })}`,
  due: { on: ["sent-things", "files"] },
  answer: (body) => snapshotArrays(body as SentThings, "pinned", "things"),
  ...(typed ? { neverRemembered: true } : {}),
});

export function useLibraryAhead(bot: Pick<Bot, "id" | "device">): void {
  useReadAhead(bot, thingsOf(bot.id, WHOLE_LIBRARY));
}

function onlyThose(known: SentThings, { filter, typed }: LibraryLook): SentThings {
  const words = typed.toLowerCase();
  const matches = (thing: SentThing) => (filter === "all" || filterOf(thing) === filter) && wordsToSearch(thing).toLowerCase().includes(words);
  return { ...known, pinned: known.pinned.filter(matches), things: known.things.filter(matches), hasMore: true };
}

function withPin({ pinned, things, ...rest }: SentThings, thing: SentThing, isPinned: boolean): SentThings {
  const others = (list: SentThing[]) => list.filter(({ id }) => id !== thing.id);
  const { pinned: _, ...unpinned } = thing;
  const placed = (list: SentThing[]) => [...others(list), isPinned ? { ...unpinned, pinned: true as const } : unpinned].sort((a, b) => b.at - a.at);
  return { ...rest, pinned: isPinned ? placed(pinned) : others(pinned), things: isPinned ? others(things) : placed(things) };
}

export interface Library {
  shown: SentThings | null;
  isAnswered: boolean;
  failed: boolean;
  askAgain(): Promise<void>;
  pin(thing: SentThing): void;
  pinFailed(id: string): string | undefined;
}

export function useLibrary(botId: string, look: LibraryLook): Library {
  const typed = look.typed.trim(), settled = useSettledText(typed, TYPING_PAUSE_MS);
  const read = thingsOf(botId, { ...look, typed: settled });
  const { value, failed, askAgain } = useRead(read);
  const { save, failed: pinFailed } = useChanges(read, "sent-things");
  const whole = useRead(thingsOf(botId, WHOLE_LIBRARY)).value;
  const lastAnswer = useRef<{ value: SentThings; of: LibraryLook } | null>(null);
  useEffect(() => { if (value) lastAnswer.current = { value, of: { ...look, typed: settled } }; });
  const isAnswered = value !== null && settled === typed;
  const last = lastAnswer.current, continues = last && last.of.filter === look.filter && typed.startsWith(last.of.typed);
  const known = continues ? last.value : whole;
  return {
    shown: isAnswered ? value : known && onlyThose(known, { ...look, typed }),
    isAnswered,
    failed,
    askAgain,
    pin: (thing) => {
      const pinned = !thing.pinned;
      const where: SentPin | null = thing.kind === "document" ? { pinned, documentId: thing.document.id } : thing.place ? { pinned, ...thing.place } : null;
      if (where) void save({ of: thing.id, path: `${pathOf(botId)}/pin`, method: "PUT", body: where, undoable: true, applied: (kept) => withPin(kept, thing, pinned) });
    },
    pinFailed,
  };
}
