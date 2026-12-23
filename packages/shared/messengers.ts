export const MESSENGER_PLATFORMS = ["telegram", "discord"] as const;
export type MessengerPlatform = (typeof MESSENGER_PLATFORMS)[number];

export const MESSENGER_LABELS: Record<MessengerPlatform, string> = { telegram: "Telegram", discord: "Discord" };

export function isMessengerPlatform(value: unknown): value is MessengerPlatform {
  return typeof value === "string" && (MESSENGER_PLATFORMS as readonly string[]).includes(value);
}

/** One platform's state for one bot, as GET /api/bots/:id/messengers answers it. Never carries a token. */
export interface MessengerStatus {
  platform: MessengerPlatform;
  state: "not_connected" | "connecting" | "online" | "error";
  /** The bot account's handle: @name on Telegram, name on Discord. */
  handle?: string;
  /** Where to open a chat with it: t.me for Telegram, the add-to-server link for Discord. */
  openUrl?: string;
  /** Telegram: a one-tap link that makes whoever opens it first the owner. Discord: send this code to the bot. */
  pairUrl?: string;
  pairCode?: string;
  /** The only person who can write to the bot directly: who claimed it with the pairing code. */
  owner?: { id: string; name?: string };
  /** Groups the owner let in: anyone there can talk to the bot. */
  groups: Array<{ id: string; name?: string }>;
  /** Groups waiting for the owner's yes. */
  waiting: Array<{ id: string; name: string; at: number }>;
  error?: string;
}

export interface MessengersStatus {
  botId: string;
  platforms: MessengerStatus[];
}
