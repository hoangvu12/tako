import { useEffect, useMemo } from "react";
import { createOutbox, type OutboxPrefs } from "./outbox-queue";
import { installSendOutbox } from "./send-outbox";
import { useStore } from "./store";
import { savedHereIfAllowed, type SavedStorage } from "@/lib/saved";

/** localStorage as an outbox's prefs. A storage that refuses a write (private browsing, a full quota) fails it. */
export function storagePrefs(storage: Pick<SavedStorage, "getItem" | "setItem" | "removeItem"> | undefined = savedHereIfAllowed()): OutboxPrefs {
  return {
    get: async (key) => { try { return storage?.getItem(key) ?? null; } catch { return null; } },
    set: async (key, value) => { if (!storage) throw new Error("This browser keeps no data."); storage.setItem(key, value); },
    remove: async (key) => { try { storage?.removeItem(key); } catch {} },
  };
}

/** The workspace this window talks to, so another server's unsent messages never go to this one. */
export function desktopOutboxKey(origin = globalThis.location?.origin ?? "") {
  return `tako.outbox.v1:${origin}` as const;
}

/** A message that could not reach the server stays in the chat as sending and goes again, with the same sendId, as soon
 * as the live connection is back or the computer is online again. */
export function useDesktopOutbox(): void {
  const { state, dispatch } = useStore();
  const outbox = useMemo(() => createOutbox(storagePrefs(), desktopOutboxKey()), []);
  useEffect(() => installSendOutbox(outbox), [outbox]);
  const ready = state.hydrated && state.connected;
  useEffect(() => { if (ready) void outbox.flush(dispatch); }, [ready, outbox, dispatch]);
  useEffect(() => {
    if (!ready) return;
    const online = () => void outbox.flush(dispatch);
    globalThis.addEventListener?.("online", online);
    return () => globalThis.removeEventListener?.("online", online);
  }, [ready, outbox, dispatch]);
}
