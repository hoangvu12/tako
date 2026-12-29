import { useCallback, useState } from "react";
import { savedHere } from "@/lib/saved";
import { partitionSidebarBots, withPrimaryTile } from "@/lib/sidebar-layout";
import type { Bot } from "@/state/store";

const COLLAPSED_KEY = "tako.mobile.home.collapsedFolders";

export type Folder<T> = { name: string; entries: T[]; unread: number };

export function homeBots(bots: readonly Bot[]): { primary: Bot | null; top: Bot[]; visible: Bot[] } {
  const parts = partitionSidebarBots([...bots]);
  const { primary } = withPrimaryTile(parts, bots.find((bot) => bot.defaultBot && !bot.hidden)?.id);
  const top = [...(primary ? [primary] : []), ...parts.pinnedBots.filter((bot) => bot.id !== primary?.id)];
  const listed = new Set([...parts.unsectionedBots, ...parts.sectionedBots, ...parts.sectionChiefs]);
  return { primary, top, visible: bots.filter((bot) => !top.includes(bot) && listed.has(bot)) };
}

export function homeFolders<T extends { unread: boolean }>(entries: readonly T[], folderOf: (entry: T) => string | undefined, order: readonly string[] = []): { folders: Folder<T>[]; loose: T[] } {
  const byName = new Map<string, T[]>();
  const loose: T[] = [];
  for (const entry of entries) {
    const name = folderOf(entry)?.trim();
    if (!name) { loose.push(entry); continue; }
    const list = byName.get(name) ?? [];
    list.push(entry);
    byName.set(name, list);
  }
  const folders = [...byName].map(([name, list]) => ({ name, entries: list, unread: list.filter((entry) => entry.unread).length }))
    .sort((a, b) => rank(order, a.name) - rank(order, b.name) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return { folders, loose };
}

const rank = (order: readonly string[], name: string) => {
  const at = order.indexOf(name);
  return at < 0 ? order.length : at;
};

function readCollapsed(): string[] {
  try {
    const value: unknown = JSON.parse(savedHere().getItem(COLLAPSED_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((name): name is string => typeof name === "string") : [];
  } catch {
    return [];
  }
}

export function useCollapsedFolders(): { collapsed: (name: string) => boolean; toggle: (name: string) => void } {
  const [names, setNames] = useState<string[]>(readCollapsed);
  const toggle = useCallback((name: string) => setNames((current) => {
    const next = current.includes(name) ? current.filter((one) => one !== name) : [...current, name];
    try { savedHere().setItem(COLLAPSED_KEY, JSON.stringify(next)); } catch {}
    return next;
  }), []);
  return { collapsed: useCallback((name: string) => names.includes(name), [names]), toggle };
}
