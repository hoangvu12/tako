import type { BotFiles } from "../../../../packages/shared/storage-api";

export type { BotFiles, BotFilesChat, BotFilesRefusal } from "../../../../packages/shared/storage-api";

export const botBytes = (bot: BotFiles) => bot.chats.reduce((sum, chat) => sum + (chat.contents?.bytes ?? 0), 0) + (bot.ownFolder?.bytes ?? 0);

export const isSized = ({ chats, ownFolder }: BotFiles) => chats.every((chat) => chat.contents) && (!ownFolder || ownFolder.bytes !== undefined);

export const filesKey = ({ botId, device }: BotFiles) => (device ? `${device.id}/${botId}` : botId);
