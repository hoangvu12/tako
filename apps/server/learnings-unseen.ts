import { heldFacts, onLibraryChange, userScope, type Scope } from "./memory-library.ts";

interface Learnings { learningsUnseen?: true; learningsWaiting?: number }

interface Bots {
  bots: ReadonlyArray<{ id: string } & Learnings>;
  bot(id: string): ({ id: string } & Learnings) | null | undefined;
  onChange(listener: (change: { type: string; botId?: string }) => void): unknown;
  patchBot(id: string, patch: { [Field in keyof Learnings]: Learnings[Field] | undefined }): unknown;
}

const BOT_SCOPE = "bot:";

export function watchUnseenLearnings(store: Bots, owner: string): { seen(botId: string): void } {
  const seen = (botId: string) => { if (store.bot(botId)?.learningsUnseen) store.patchBot(botId, { learningsUnseen: undefined }); };
  const countAgain = (bot: Bots["bots"][number]) => {
    const waiting = heldFacts([`${BOT_SCOPE}${bot.id}`, userScope(owner)]).length || undefined;
    if (waiting !== bot.learningsWaiting) store.patchBot(bot.id, { learningsWaiting: waiting });
    if (!waiting) seen(bot.id);
  };
  store.bots.forEach(countAgain);
  store.onChange((change) => {
    const bot = change.type === "bot" && change.botId ? store.bot(change.botId) : null;
    if (bot) countAgain(bot);
  });
  onLibraryChange((scope: Scope, heldBy) => {
    const ownBot = scope.startsWith(BOT_SCOPE) ? scope.slice(BOT_SCOPE.length) : null;
    if (heldBy !== undefined) {
      const bot = store.bot(ownBot ?? heldBy ?? "");
      if (bot && !bot.learningsUnseen) store.patchBot(bot.id, { learningsUnseen: true });
      return;
    }
    for (const bot of store.bots) if (ownBot === null || ownBot === bot.id) countAgain(bot);
  });
  return { seen };
}
