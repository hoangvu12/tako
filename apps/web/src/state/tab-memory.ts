import { tabId } from "@/components/organisms/right-side/tab-kinds";
import type { RightSide } from "./right-side";

const memories: Array<Map<string, unknown>> = [];

export function keptWhileTabIsOpen<Kept>(): Map<string, Kept> {
  const kept = new Map<string, Kept>();
  memories.push(kept);
  return kept;
}

export function forgetClosedTabs({ chats, appTabs }: RightSide): void {
  const open = new Set([...Object.values(chats).flatMap(({ tabs }) => tabs), ...appTabs].map(tabId));
  for (const kept of memories) for (const id of kept.keys()) if (!open.has(id)) kept.delete(id);
}
