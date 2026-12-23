import { PERSON_TAG, personNameClash, personTagNames } from "../../../packages/shared/person-mention.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import type { Store, StoreChange } from "../store.ts";
import { translatedLine } from "./app-line.ts";

export interface BotNameClashDeps {
  store: Pick<Store, "bots" | "bot" | "appendMessage" | "onChange">;
  /** The name the person here goes by (Settings → Profile), if any. */
  profileName(): string | undefined;
}

export function createBotNameClash(deps: BotNameClashDeps) {
  const { store } = deps;
  /** Each bot's name when last looked at: only a new name is checked, so a restart says nothing again. */
  const seen = new Map(store.bots.map((bot) => [bot.id, bot.name]));

  function people() {
    const own = deps.profileName()?.trim();
    const tags = own ? personTagNames(own).filter((tag) => tag !== PERSON_TAG) : [];
    return own && tags.length ? [{ name: own, tags }] : [];
  }

  /** The warning a bot named `name` gets in create_bot's result (English, for the model), or null when no person here
   * goes by it. */
  function warning(name: string): string | null {
    const person = personNameClash(name, people());
    return person ? serverLine(undefined, "server.bots.nameClash", { person, name }) : null;
  }

  const unsubscribe = store.onChange((change: StoreChange) => {
    if (change.type === "bot.deleted" || change.type === "bot.left") { seen.delete(change.botId); return; }
    if (change.type !== "bot") return;
    const bot = store.bot(change.botId);
    if (!bot || seen.get(bot.id) === bot.name) return;
    seen.set(bot.id, bot.name);
    const person = bot.hidden ? null : personNameClash(bot.name, people());
    if (!person) return;
    const { english, event } = translatedLine({ kind: "same-name", name: person }, conversationLanguage(bot.threadId), "server.bots.nameClash", { person, name: bot.name });
    store.appendMessage(bot.threadId, { role: "bot", kind: "activity", tool: { name: `notice: ${english}`, ok: true }, event });
  });

  return { warning, stop: unsubscribe };
}
