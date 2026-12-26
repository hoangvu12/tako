import { useEffect, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";

const requests = new Set<(threadId: string) => void>();
const watchers = new Set<() => void>();
let openThreadId: string | null = null;

export function requestChatFind(threadId: string): void {
  for (const request of Array.from(requests)) request(threadId);
}

function publish(next: string | null) {
  if (next === openThreadId) return;
  openThreadId = next;
  for (const watch of Array.from(watchers)) watch();
}

export function useChatFindRequests(threadId: string, open: boolean, setOpen: Dispatch<SetStateAction<boolean>>): void {
  useEffect(() => {
    const request = (target: string) => {
      if (target === threadId) setOpen((current) => !current);
    };
    requests.add(request);
    return () => {
      requests.delete(request);
    };
  }, [threadId, setOpen]);
  useEffect(() => {
    if (!open) return;
    publish(threadId);
    return () => {
      if (openThreadId === threadId) publish(null);
    };
  }, [threadId, open]);
}

function subscribe(watch: () => void) {
  watchers.add(watch);
  return () => {
    watchers.delete(watch);
  };
}

export function useChatFindOpen(threadId: string): boolean {
  return useSyncExternalStore(subscribe, () => openThreadId === threadId, () => false);
}
