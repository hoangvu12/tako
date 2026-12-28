import { activeLocale } from "@/lib/i18n";
import type { BotFiles } from "../../../../packages/shared/storage-api";

export type { BotFiles, BotFilesChat, BotFilesRefusal } from "../../../../packages/shared/storage-api";

const KB = 1024, MB = KB * 1024, GB = MB * 1024;

export function formatSize(bytes: number): string {
  const number = (value: number, digits: number) => new Intl.NumberFormat(activeLocale(), { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value);
  if (bytes >= GB) return `${number(bytes / GB, 1)} GB`;
  if (bytes >= MB) return `${number(Math.round(bytes / MB), 0)} MB`;
  return `${number(Math.ceil(bytes / KB), 0)} KB`;
}

export const botBytes = (bot: BotFiles) => bot.chats.reduce((sum, chat) => sum + (chat.contents?.bytes ?? 0), 0) + (bot.ownFolder?.bytes ?? 0);

export const isSized = ({ chats, ownFolder }: BotFiles) => chats.every((chat) => chat.contents) && (!ownFolder || ownFolder.bytes !== undefined);

export const filesKey = ({ botId, device }: BotFiles) => (device ? `${device.id}/${botId}` : botId);
