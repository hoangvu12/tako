import { useSyncExternalStore } from "react";
import type { SentBefore } from "@/state/server-data/forward";

export interface ToForward extends SentBefore {
  botId: string;
  saidBy: string;
  words: string;
}

let current: ToForward | null = null;
const watchers = new Set<() => void>();
const publish = (next: ToForward | null) => {
  current = next;
  for (const watch of watchers) watch();
};
const subscribe = (watch: () => void) => { watchers.add(watch); return () => { watchers.delete(watch); }; };

export const openForward = (sent: ToForward): void => publish(sent);
export const closeForward = (sent: ToForward): void => { if (current === sent) publish(null); };
export const useToForward = (): ToForward | null => useSyncExternalStore(subscribe, () => current, () => current);
