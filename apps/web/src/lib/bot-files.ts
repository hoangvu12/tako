import { useCallback, useEffect, useState } from "react";

import { activeLocale } from "@/lib/i18n";
import { api } from "@/state/api";
import { ON_DEVICE_PARAM } from "../../../../packages/shared/device-link";
import type { BotFiles, BotFilesCleaned, BotFilesReport } from "../../../../packages/shared/storage-api";

export type { BotFiles, BotFilesChat, BotFilesContents, BotFilesRefusal, BotFilesReport } from "../../../../packages/shared/storage-api";

const POLL_MS = 1_500;
const KB = 1024, MB = KB * 1024, GB = MB * 1024;

export function formatSize(bytes: number): string {
  const number = (value: number, digits: number) => new Intl.NumberFormat(activeLocale(), { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value);
  if (bytes >= GB) return `${number(bytes / GB, 1)} GB`;
  if (bytes >= MB) return `${number(Math.round(bytes / MB), 0)} MB`;
  return `${number(Math.ceil(bytes / KB), 0)} KB`;
}

export const botBytes = (bot: BotFiles) => bot.chats.reduce((sum, chat) => sum + (chat.contents?.bytes ?? 0), 0) + (bot.ownFolder?.bytes ?? 0);

export const filesKey = ({ botId, device }: BotFiles) => (device ? `${device.id}/${botId}` : botId);

export const cleanChatFolder = ({ botId, device }: BotFiles, chatId: string) =>
  api<BotFilesCleaned>(`/api/storage/bot-files/${encodeURIComponent(botId)}/${encodeURIComponent(chatId)}${device ? `?${ON_DEVICE_PARAM}=${encodeURIComponent(device.id)}` : ""}`, { method: "DELETE" });

export function useBotFiles(): { report: BotFilesReport | null; failed: boolean; reload: () => void } {
  const [report, setReport] = useState<BotFilesReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let current = true;
    let timer: number | undefined;
    const load = () => api<BotFilesReport>("/api/storage/bot-files").then((next) => {
      if (!current) return;
      setReport(next);
      setFailed(false);
      if (next.measuring) timer = window.setTimeout(load, POLL_MS);
    }).catch(() => { if (current) setFailed(true); });
    void load();
    return () => { current = false; window.clearTimeout(timer); };
  }, [version]);
  return { report, failed, reload: useCallback(() => setVersion((n) => n + 1), []) };
}
