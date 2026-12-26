import { heldFacts, onLibraryChange, userScope, type Scope } from "./memory-library.ts";

interface Bots {
  bots: ReadonlyArray<{ id: string; learningsUnseen?: true }>;
  bot(id: string): { id: string; learningsUnseen?: true } | null | undefined;
  patchBot(id: string, patch: { learningsUnseen: true | undefined }): unknown;
}

const BOT_SCOPE = "bot:";

export function watchUnseenLearnings(store: Bots, owner: string): { seen(botId: string): void } {
  const waitingFor = (botId: string) => heldFacts([`${BOT_SCOPE}${botId}`, userScope(owner)]).length > 0;
  const seen = (botId: string) => { if (store.bot(botId)?.learningsUnseen) store.patchBot(botId, { learningsUnseen: undefined }); };
  onLibraryChange((scope: Scope, heldBy) => {
    const ownBot = scope.startsWith(BOT_SCOPE) ? scope.slice(BOT_SCOPE.length) : null;
    if (heldBy !== undefined) {
      const bot = store.bot(ownBot ?? heldBy ?? "");
      if (bot && !bot.learningsUnseen) store.patchBot(bot.id, { learningsUnseen: true });
      return;
    }
    for (const bot of store.bots) if (bot.learningsUnseen && (ownBot === null || ownBot === bot.id) && !waitingFor(bot.id)) seen(bot.id);
  });
  return { seen };
}
