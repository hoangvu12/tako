import { type Bot, useStore } from "@/state/store";
import { lastPreviewable, sidebarPreviewMessages, botPreview } from "@/components/organisms/sidebar/sidebar-preview";
import { botShowsUnread } from "@/lib/bot-unread";
import { t } from "@/lib/i18n";
import { listTime } from "../time";

export type Entry = { id: string; bot: Bot; at: number; preview: string; unread: boolean };

export function sameEntry(a: Entry, b: Entry): boolean {
  return a.bot === b.bot && a.at === b.at && a.preview === b.preview && a.unread === b.unread;
}
export function lastAt(owner: Bot): number {
  return lastPreviewable(sidebarPreviewMessages(owner))?.at ?? owner.tasks?.reduce((max, task) => task.chatGroup ? max : Math.max(max, task.createdAt ?? 0), 0) ?? 0;
}

export function botEntry(bot: Bot, instances: ReturnType<typeof useStore>["state"]["instances"]): Entry {
  return { id: bot.id, bot, at: lastAt(bot), preview: botPreview(bot, sidebarPreviewMessages(bot), instances), unread: botShowsUnread(bot) };
}

export function unreadRowLabel(name: string, entry: Pick<Entry, "unread" | "at" | "preview">): string | undefined {
  if (!entry.unread) return undefined;
  return [t("mobile.home.unreadChat", { name }), entry.at > 0 ? listTime(entry.at) : "", entry.preview.trim()].filter(Boolean).join(", ");
}
