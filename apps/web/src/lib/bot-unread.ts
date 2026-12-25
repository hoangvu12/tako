
import { onBotRow } from "../../../../packages/shared/wire";

type UnreadBot = {
  unread?: boolean;
  threadId?: string;
  mainThreadId?: string;
  tasks?: ReadonlyArray<{ threadId?: string; unread?: boolean; routineRunId?: string; background?: true; archivedAt?: number; chatGroup?: unknown }> | null;
};

export function botShowsUnread(bot: UnreadBot): boolean {
  if (!bot.tasks?.length) return Boolean(bot.unread);
  const home = bot.mainThreadId && bot.tasks.some((task) => task.threadId === bot.mainThreadId) ? bot.mainThreadId : bot.threadId;
  const shown = home === undefined ? undefined : bot.tasks.find((task) => task.threadId === home);
  if (!shown) return bot.tasks.some((task) => Boolean(task.unread) && onBotRow(task) && task.archivedAt === undefined);
  return Boolean(shown.unread) && onBotRow(shown) && shown.archivedAt === undefined;
}

const SHOWN_COUNT = /^\(\d+\) /;

export function titleWithUnread(title: string, count: number): string {
  const own = title.replace(SHOWN_COUNT, "");
  return count > 0 ? `(${count}) ${own}` : own;
}

export function showBrowserUnread(count: number): void {
  document.title = titleWithUnread(document.title, count);
  // Chromium and Safari badge an installed web app's icon from this; other browsers lack the API.
  const badge = count > 0 ? navigator.setAppBadge?.(count) : navigator.clearAppBadge?.();
  void badge?.catch(() => {});
}
