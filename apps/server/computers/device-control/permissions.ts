import { join } from "node:path";
import { z } from "zod";

import { COMPUTER_MAY, COMPUTER_STOPS, type ComputerAnswer, type ComputerMay, type ComputerStop, type ComputerUseView } from "../../../../packages/shared/computer-use.ts";
import { readSavedStateOrEmpty, writeFileAtomicIfChanged } from "../../atomic.ts";
import { listChanged } from "../../list-changes.ts";

const saved = z.object({
  bots: z.record(z.string(), z.enum(COMPUTER_MAY)),
  chats: z.record(z.string(), z.object({ bot: z.string(), stopped: z.object({ turn: z.string(), why: z.enum(COMPUTER_STOPS) }).nullable() })),
});
type Saved = z.infer<typeof saved>;

export interface BotTurn { bot: string; chat: string; turn: string }

export function computerPermissions(dataDir: string) {
  const file = join(dataDir, "computer-use.json");
  const read = () => readSavedStateOrEmpty<Saved>(file, saved, { bots: {}, chats: {} });
  const write = (next: Saved) => {
    writeFileAtomicIfChanged(file, `${JSON.stringify(next, null, 2)}\n`);
    listChanged("computer-permissions");
  };

  return {
    refusal({ bot, chat, turn }: BotTurn): "ask" | "never" | { stopped: ComputerStop } | null {
      const { bots, chats } = read();
      if (bots[bot] === "never") return "never";
      const said = chats[chat]?.bot === bot ? chats[chat] : undefined;
      if (said?.stopped?.turn === turn) return { stopped: said.stopped.why };
      const allowedInChat = said !== undefined && !said.stopped;
      return allowedInChat || bots[bot] === "always" ? null : "ask";
    },
    allow(bot: string, chat: string, answer: Exclude<ComputerAnswer, "deny">): void {
      const { bots, chats } = read();
      write({ bots: answer === "always" ? { ...bots, [bot]: "always" } : bots, chats: { ...chats, [chat]: { bot, stopped: null } } });
    },
    bots: (): ComputerUseView["bots"] => Object.entries(read().bots).map(([botId, may]) => ({ botId, may })),
    change(bot: string, may: ComputerMay): void {
      const { bots, chats } = read();
      write({ bots: { ...bots, [bot]: may }, chats: Object.fromEntries(Object.entries(chats).filter(([, said]) => said.bot !== bot || said.stopped)) });
    },
    stop({ bot, chat, turn }: BotTurn, why: ComputerStop): void {
      const { bots, chats } = read();
      write({ bots, chats: { ...chats, [chat]: { bot, stopped: { turn, why } } } });
    },
  };
}
