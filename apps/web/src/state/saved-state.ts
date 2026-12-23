import type { Action, BotAnnouncement } from "./store";

export interface SavedSnapshot {
  bots: BotAnnouncement[];
}

export function savedStateAction(botId: string, snapshot: SavedSnapshot): Extract<Action, { type: "botPatched" }> | undefined {
  const bot = snapshot.bots.find((candidate) => candidate.id === botId);
  if (!bot) return undefined;
  const { messages: _messages, ...settings } = bot;
  return { type: "botPatched", bot: settings };
}
