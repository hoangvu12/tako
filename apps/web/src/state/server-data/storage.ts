import { THIS_DEVICE } from "@/lib/device-facts";
import { filesKey } from "@/lib/bot-files";
import type { BotFiles, BotFilesCleaned, BotFilesReport } from "../../../../../packages/shared/storage-api";
import { snapshotArrays } from "../api";
import { useChanges } from "./changes";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const FOLDERS_GROW_WITHOUT_EVENT_MS = 60_000;

const BOT_FILES: Read<BotFilesReport> = {
  path: "/api/storage/bot-files",
  due: { on: ["files", "bot.deleted"], afterMs: FOLDERS_GROW_WITHOUT_EVENT_MS },
  answer: (body) => snapshotArrays(body as BotFilesReport, "bots"),
  fromSeveralDevices: "known first",
  whileRunning: { isRunning: ({ measuring }) => measuring, askEveryMs: 1_500 },
};

export const useBotFiles = (): Shown<BotFilesReport> => useRead(BOT_FILES);

export interface ChatFolders {
  isCleaning(bot: BotFiles, chatId: string): boolean;
  whyNotCleaned(bot: BotFiles, chatId: string): Error | null;
  clean(bot: BotFiles, chatId: string): Promise<BotFilesCleaned>;
}

export function useChatFolders(): ChatFolders {
  const { busy, whyFailed, saveForReply } = useChanges(BOT_FILES, "only this read");
  const keyOf = (bot: BotFiles, chatId: string) => `${filesKey(bot)}/${chatId}`;
  return {
    isCleaning: (bot, chatId) => busy(keyOf(bot, chatId)),
    whyNotCleaned: (bot, chatId) => whyFailed(keyOf(bot, chatId)),
    clean: (bot, chatId) => saveForReply<BotFilesCleaned>({
      of: keyOf(bot, chatId), onDevice: bot.device?.id ?? THIS_DEVICE,
      path: `${BOT_FILES.path}/${encodeURIComponent(bot.botId)}/${encodeURIComponent(chatId)}`, method: "DELETE",
      applied: (report) => ({ ...report, bots: report.bots.map((one) => (filesKey(one) === filesKey(bot) ? { ...one, chats: one.chats.filter((chat) => chat.chatId !== chatId) } : one)) }),
    }),
  };
}

interface AttachmentStorage { usedBytes: number; maxBytes: number }
interface AttachmentsCleared extends AttachmentStorage { removed: number; freedBytes: number; failed: number }

const CHATS_ADD_FILES_WITHOUT_EVENT_MS = 60_000;
const ATTACHMENTS: Read<AttachmentStorage> = {
  path: "/api/attachment-storage",
  due: { afterMs: CHATS_ADD_FILES_WITHOUT_EVENT_MS },
  answer: (body) => body as AttachmentStorage,
};

export const useAttachmentStorage = (): Shown<AttachmentStorage> => useRead(ATTACHMENTS);

export function useClearAttachments(): { isClearing: boolean; clear(): Promise<AttachmentsCleared> } {
  const { busy, saveForReply } = useChanges(ATTACHMENTS, "only this read");
  return {
    isClearing: busy("clear"),
    clear: () => saveForReply<AttachmentsCleared>({ of: "clear", path: ATTACHMENTS.path, method: "POST", replied: (_kept, left) => left }),
  };
}
