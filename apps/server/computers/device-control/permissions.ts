import { join } from "node:path";
import { z } from "zod";

import { COMPUTER_MAY, type ComputerAnswer, type ComputerMay, type ComputerUseView } from "../../../../packages/shared/computer-use.ts";
import { readSavedStateOrEmpty, writeFileAtomicIfChanged } from "../../atomic.ts";

const saved = z.object({
  bots: z.record(z.string(), z.enum(COMPUTER_MAY)),
  /** A chat the person allowed, until they stop it: then the turn they stopped. */
  chats: z.record(z.string(), z.object({ bot: z.string(), stoppedTurn: z.string().nullable() })),
});
type Saved = z.infer<typeof saved>;

export interface BotTurn { bot: string; chat: string; turn: string }

/** What the person decided about bots on this device. Read for every call, so a change counts for the next one. */
export function computerPermissions(dataDir: string) {
  const file = join(dataDir, "computer-use.json");
  const read = () => readSavedStateOrEmpty<Saved>(file, saved, { bots: {}, chats: {} });
  const write = (next: Saved) => { writeFileAtomicIfChanged(file, `${JSON.stringify(next, null, 2)}\n`); };

  return {
    refusal({ bot, chat, turn }: BotTurn): "ask" | "never" | "stopped" | null {
      const { bots, chats } = read();
      if (bots[bot] === "never") return "never";
      const said = chats[chat]?.bot === bot ? chats[chat] : undefined;
      if (said?.stoppedTurn) return said.stoppedTurn === turn ? "stopped" : "ask";
      return said || bots[bot] === "always" ? null : "ask";
    },
    allow(bot: string, chat: string, answer: Exclude<ComputerAnswer, "deny">): void {
      const { bots, chats } = read();
      write({ bots: answer === "always" ? { ...bots, [bot]: "always" } : bots, chats: { ...chats, [chat]: { bot, stoppedTurn: null } } });
    },
    bots: (): ComputerUseView["bots"] => Object.entries(read().bots).map(([botId, may]) => ({ botId, may })),
    change(bot: string, may: ComputerMay): void {
      const { bots, chats } = read();
      write({ bots: { ...bots, [bot]: may }, chats: Object.fromEntries(Object.entries(chats).filter(([, said]) => said.bot !== bot || said.stoppedTurn)) });
    },
    stop({ bot, chat, turn }: BotTurn): void {
      const { bots, chats } = read();
      write({ bots, chats: { ...chats, [chat]: { bot, stoppedTurn: turn } } });
    },
  };
}
