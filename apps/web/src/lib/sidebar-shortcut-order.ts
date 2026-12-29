export function shownBotIds(root: ParentNode | null | undefined): string[] | null {
  if (!root) return null;
  const ids = [...root.querySelectorAll<HTMLElement>("[data-sidebar-bot-row]")].map((row) => row.dataset.sidebarBotRow ?? "");
  return [...new Set(ids.filter(Boolean))];
}

export function shortcutTargets<T extends { id: string }>(bots: readonly T[], shownIds: readonly string[] | null): T[] {
  return shownIds?.length === 0 ? [] : shortcutBots(bots, shownIds).slice(0, 9);
}

export function shortcutBots<T extends { id: string }>(bots: readonly T[], shownIds: readonly string[] | null): T[] {
  if (!shownIds?.length) return [...bots];
  const byId = new Map(bots.map((bot) => [bot.id, bot]));
  return shownIds.flatMap((id) => byId.get(id) ?? []);
}

export function nextShortcutBot<T extends { id: string }>(bots: readonly T[], selectedId: string | null | undefined, step: 1 | -1): T | undefined {
  if (bots.length === 0) return undefined;
  const index = bots.findIndex((bot) => bot.id === selectedId);
  if (index === -1) return step > 0 ? bots[0] : bots.at(-1);
  return bots[(index + step + bots.length) % bots.length];
}
