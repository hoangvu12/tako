import { join } from "node:path";
import { z } from "zod";

import { COMPUTER_MAY, COMPUTER_STOPS, type ComputerAnswer, type ComputerMay, type ComputerStop } from "../../../../packages/shared/computer-use.ts";
import { readSavedStateOrEmpty, writeFileAtomicIfChanged } from "../../atomic.ts";
import { listChanged } from "../../list-changes.ts";

const saved = z.object({
  may: z.enum(COMPUTER_MAY).default("ask"),
  saidInChat: z.record(z.string(), z.object({ bot: z.string(), onlyTurn: z.string().optional(), stopped: z.object({ turn: z.string(), why: z.enum(COMPUTER_STOPS) }).nullable() })).default({}),
});
type Saved = z.output<typeof saved>;

export interface BotTurn { bot: string; chat: string; turn: string }

export function computerPermissions(dataDir: string) {
  const file = join(dataDir, "computer-use.json");
  const read = () => readSavedStateOrEmpty<Saved>(file, saved, { may: "ask", saidInChat: {} });
  const write = (next: Saved) => {
    writeFileAtomicIfChanged(file, `${JSON.stringify(next, null, 2)}\n`);
    listChanged("computer-permissions");
  };

  return {
    refusal({ bot, chat, turn }: BotTurn): "ask" | "never" | { stopped: ComputerStop } | null {
      const { may, saidInChat } = read();
      if (may === "never") return "never";
      const said = saidInChat[chat]?.bot === bot ? saidInChat[chat] : undefined;
      if (said?.stopped?.turn === turn) return { stopped: said.stopped.why };
      const allowedInChat = said !== undefined && !said.stopped && (said.onlyTurn === undefined || said.onlyTurn === turn);
      return allowedInChat || may === "always" ? null : "ask";
    },
    allow(bot: string, chat: string, answer: Exclude<ComputerAnswer, "deny"> | { onlyTurn: string }): void {
      const { may, saidInChat } = read();
      if (may === "never") return;
      const yes = typeof answer === "string" ? { bot, stopped: null } : { bot, stopped: null, ...answer };
      write({ may: answer === "always" ? "always" : may, saidInChat: { ...saidInChat, [chat]: yes } });
    },
    may: (): ComputerMay => read().may,
    change(may: ComputerMay): void {
      write({ may, saidInChat: Object.fromEntries(Object.entries(read().saidInChat).filter(([, said]) => said.stopped)) });
    },
    stop({ bot, chat, turn }: BotTurn, why: ComputerStop): void {
      const { may, saidInChat } = read();
      write({ may, saidInChat: { ...saidInChat, [chat]: { bot, stopped: { turn, why } } } });
    },
  };
}
