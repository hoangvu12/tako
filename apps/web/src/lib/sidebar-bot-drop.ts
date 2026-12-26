export type BotLists = ReadonlyMap<string, readonly string[]>;

export type BotDrop =
  | { kind: "row"; botId: string; place: "before" | "after" }
  | { kind: "end"; list: string };

export type BotMove = { section: string; order: string[] };

export function botListOf(lists: BotLists, botId: string): string | undefined {
  for (const [list, ids] of lists) if (ids.includes(botId)) return list;
  return undefined;
}

function placed(lists: BotLists, botId: string, from: string, to: string, at: (others: string[]) => number): BotMove | null {
  const current = lists.get(to) ?? [];
  const order = current.filter((id) => id !== botId);
  order.splice(at(order), 0, botId);
  if (from === to && order.every((id, index) => id === current[index])) return null;
  return { section: to, order };
}

export function planBotDrop(lists: BotLists, botId: string, drop: BotDrop): BotMove | null {
  const from = botListOf(lists, botId);
  if (from === undefined) return null;
  if (drop.kind === "end") return lists.has(drop.list) ? placed(lists, botId, from, drop.list, (others) => others.length) : null;
  const to = botListOf(lists, drop.botId);
  if (drop.botId === botId || to === undefined) return null;
  return placed(lists, botId, from, to, (others) => others.indexOf(drop.botId) + (drop.place === "after" ? 1 : 0));
}

export function stepBot(lists: BotLists, botId: string, direction: -1 | 1): BotMove | null {
  const from = botListOf(lists, botId);
  if (from === undefined) return null;
  const ids = lists.get(from)!;
  const index = ids.indexOf(botId);
  if (index + direction < 0 || index + direction >= ids.length) return null;
  return placed(lists, botId, from, from, () => index + direction);
}

export function stepKey(event: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): -1 | 1 | null {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  return event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : null;
}

export function unusedName(base: string, taken: readonly string[]): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}
