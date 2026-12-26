import { useCallback, useEffect, useState } from "react";
import {
  mergeSectionOrder, orderedSidebarSections, SIMPLE_FIRST_SECTION_IDS, SIMPLE_LAST_SECTION_IDS, simpleOrderedSections, userSectionId, userSectionName,
} from "@/lib/sidebar-layout";
import {
  loadSectionOrder, loadSimpleSectionOrder, saveSimpleSectionOrder, SIDEBAR_SECTION_ORDER_KEY, SIMPLE_SIDEBAR_SECTION_ORDER_KEY,
} from "@/lib/sidebar-preferences";
import { pullSyncedPrefs, pushSyncedPrefsSoon } from "@/lib/synced-prefs";

const ORDER_KEYS = [SIDEBAR_SECTION_ORDER_KEY, SIMPLE_SIDEBAR_SECTION_ORDER_KEY];

type Saved = { order: string[]; simple: string[] };

export function orderedFolders(natural: readonly string[], saved: Saved): string[] {
  const ids = orderedSidebarSections(natural.map(userSectionId), saved.order);
  return simpleOrderedSections(ids, saved.simple).flatMap((id) => {
    const name = userSectionName(id);
    return name === null ? [] : [name];
  });
}

export function reorderedFolders(simple: readonly string[], names: readonly string[]): string[] {
  return mergeSectionOrder([...simple], [...SIMPLE_FIRST_SECTION_IDS, ...names.map(userSectionId), ...SIMPLE_LAST_SECTION_IDS]);
}

export function folderSlot(others: readonly { middle: number; above: boolean }[], top: number, bottom: number): number {
  return others.filter((other) => other.above ? other.middle <= top : other.middle < bottom).length;
}

export function moveTo<T>(list: readonly T[], from: number, to: number): T[] {
  const next = list.filter((_, index) => index !== from);
  next.splice(to, 0, list[from]!);
  return next;
}

const read = (): Saved => ({ order: loadSectionOrder(), simple: loadSimpleSectionOrder() });

export function useFolderOrder(): { saved: Saved; save: (names: readonly string[]) => void } {
  const [saved, setSaved] = useState(read);
  useEffect(() => {
    const changed = (event: StorageEvent) => { if (event.key === null || ORDER_KEYS.includes(event.key)) setSaved(read()); };
    window.addEventListener("storage", changed);
    void pullSyncedPrefs(ORDER_KEYS).then(() => setSaved(read()));
    return () => window.removeEventListener("storage", changed);
  }, []);
  const save = useCallback((names: readonly string[]) => {
    const simple = reorderedFolders(loadSimpleSectionOrder(), names);
    saveSimpleSectionOrder(simple);
    setSaved(read());
    pushSyncedPrefsSoon([SIMPLE_SIDEBAR_SECTION_ORDER_KEY]);
  }, []);
  return { saved, save };
}
