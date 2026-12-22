import { join } from "node:path";
import { z } from "zod";

import type { BotRecord, Store } from "../store.ts";
import { savedById } from "./saved-by-id.ts";

const entrySchema = z.object({ name: z.string(), to: z.string().min(1), at: z.number(), held: z.array(z.string()) });
export type MovedOut = z.infer<typeof entrySchema> & { botId: string };

export function movedOutEntries(dataDir: string) {
  const { entries, save } = savedById(join(dataDir, "moved-out.json"), entrySchema);
  return {
    get(botId: string): MovedOut | null {
      const entry = entries.get(botId);
      return entry ? { botId, ...entry } : null;
    },
    bot(botId: string) {
      const entry = entries.get(botId);
      return entry ? { id: botId, name: entry.name, moved: true } : null;
    },
    all: (): MovedOut[] => [...entries].map(([botId, entry]) => ({ botId, ...entry })),
    add({ botId, ...entry }: MovedOut): void {
      entries.set(botId, entry);
      save();
    },
    remove(botId: string): void {
      if (entries.delete(botId)) save();
    },
  };
}

export type MovedOutEntries = ReturnType<typeof movedOutEntries>;

export const livesOn = (entry: Pick<MovedOut, "name">, device: string): string => `${entry.name} lives on ${device} now.`;

export interface LeaveDeps {
  store: Pick<Store, "patchBot" | "deleteBot">;
  movedOut: MovedOutEntries;
}

export function leaveForGood(deps: LeaveDeps, bot: BotRecord, to: string, at: number): void {
  const held = (bot.movedTo?.held ?? []).filter((key) => !key.startsWith("routine:"));
  deps.movedOut.add({ botId: bot.id, name: bot.name, to, at, held });
  if (bot.defaultBot) deps.store.patchBot(bot.id, { defaultBot: undefined, chiefOfStaff: undefined });
  deps.store.deleteBot(bot.id, { livesElsewhere: true });
}
