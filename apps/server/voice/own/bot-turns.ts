import { startOnceFree } from "../../host/start-once-free.ts";
import { dispatchRefusal } from "../../routine-recovery.ts";
import type { BotInChat } from "./asked-by-bots.ts";

export interface BotTurnsDeps {
  isThere(chat: BotInChat): boolean;
  busy(chat: BotInChat): boolean;
  start(chat: BotInChat, note: string): Promise<unknown>;
}

export const createBotTurns = ({ isThere, busy, start }: BotTurnsDeps) => (chat: BotInChat, noteNow: () => string | undefined): Promise<void> =>
  new Promise((resolve, reject) => {
    const wait = (): void => startOnceFree({
      isWanted: () => isThere(chat),
      isBusy: () => busy(chat),
      start() {
        const note = noteNow();
        if (!note) return resolve();
        start(chat, note).then(() => resolve(), (error: unknown) => (dispatchRefusal(error).cause === "busy" ? wait() : reject(error)));
      },
      dropped: resolve,
    });
    wait();
  });
