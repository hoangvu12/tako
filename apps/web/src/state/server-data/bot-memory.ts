import type { MemoryPlace } from "@/lib/memory-library";
import type { LibraryView } from "../../../../../packages/shared/memory-library";
import { snapshotArrays } from "../api";
import type { Bot } from "../store";
import { sendTo } from "./changes";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import type { Read } from "./read";
import { useReadAhead } from "./read-ahead";
import { useAskedDevice, useRead, type Shown } from "./use-read";

const TYPED_BY_HAND = { own: "behavior", shared: "user_profile" } as const satisfies Record<MemoryPlace, string>;
const FORGET_AT_ONCE = 10_000;
const pathOf = (botId: string) => `/api/bots/${encodeURIComponent(botId)}/library`;

const memoryOf = (botId: string): Read<LibraryView> => ({
  path: pathOf(botId),
  due: { on: ["memory"] },
  answer: (body) => snapshotArrays(body as LibraryView, "facts", "shared", "review", "approved"),
});

export const useBotMemory = (botId: string, isWanted = true): Shown<LibraryView> => useRead(isWanted ? memoryOf(botId) : null);

export function useBotMemoryAhead(bot: Pick<Bot, "id" | "device">, isWanted: boolean): void {
  useReadAhead(bot, isWanted ? memoryOf(bot.id) : null);
}

export interface MemorySaves {
  add(place: MemoryPlace, fact: string): Promise<void>;
  change(id: string, text: string): Promise<void>;
  keep(id: string): Promise<void>;
  forget(id: string): Promise<{ undo: string }>;
  forgetMany(ids: readonly string[]): Promise<void>;
  undoForget(undo: string): Promise<void>;
  markSeen(): Promise<void>;
}

export function useMemorySaves(botId: string): MemorySaves {
  const device = useAskedDevice(), answers = useKeptAnswers();
  const send = <Reply = void>(method: "POST" | "PATCH" | "DELETE", to: string, body?: object) => sendTo<Reply>(device, { path: `${pathOf(botId)}/${to}`, method, ...(body ? { body } : {}) });
  const untilShown = async <Reply>(sent: Promise<Reply>): Promise<Reply> => {
    try {
      return await sent;
    } finally {
      await makeDueOn(answers, "memory");
    }
  };
  const forgetInParts = async (ids: readonly string[]) => {
    for (let from = 0; from < ids.length; from += FORGET_AT_ONCE) await send("POST", "forget", { ids: ids.slice(from, from + FORGET_AT_ONCE) });
  };
  return {
    add: (place, fact) => untilShown(send("POST", "facts", { type: TYPED_BY_HAND[place], fact })),
    change: (id, text) => untilShown(send("PATCH", `facts/${encodeURIComponent(id)}`, { text })),
    keep: (id) => untilShown(send("POST", `facts/${encodeURIComponent(id)}/keep`)),
    forget: (id) => untilShown(send<{ undo: string }>("DELETE", `facts/${encodeURIComponent(id)}`)),
    forgetMany: (ids) => untilShown(forgetInParts(ids)),
    undoForget: (undo) => untilShown(send("POST", `undo/${encodeURIComponent(undo)}`)),
    markSeen: () => send("POST", "seen"),
  };
}
