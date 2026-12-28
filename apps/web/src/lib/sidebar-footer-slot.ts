import { useSyncExternalStore } from "react";

let slot: HTMLElement | null = null;
const listeners = new Set<() => void>();

export function setSidebarFooterSlot(element: HTMLElement | null): void {
  if (element === slot) return;
  slot = element;
  for (const listener of listeners) listener();
}

export function useSidebarFooterSlot(): HTMLElement | null {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    () => slot,
    () => null,
  );
}
