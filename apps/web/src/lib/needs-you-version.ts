type VersionedBot = { id: string; activity?: string; tasks?: ReadonlyArray<{ activity?: string; unread?: boolean }> };

export function needsYouVersion(bots: readonly VersionedBot[], notifications: ReadonlyArray<{ read: boolean }>): string {
  const bot = (one: VersionedBot) => `${one.id}:${one.activity ?? ""}:${(one.tasks ?? []).filter((task) => task.activity === "waiting-on-you").length}:${(one.tasks ?? []).filter((task) => task.unread).length}`;
  return `${bots.map(bot).join("|")}|${notifications.length}:${notifications.filter((entry) => !entry.read).length}`;
}
