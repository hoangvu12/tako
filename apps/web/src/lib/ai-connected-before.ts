import { useEffect, useSyncExternalStore } from "react";
import { engineReady } from "@/components/EngineLibrary";
import { useOtherDevice } from "@/lib/other-device";
import type { InstanceInfo } from "@/state/store";
import { savedHere } from "@/lib/saved";

export const AI_CONNECTED_BEFORE_KEY = "tako.aiConnectedBefore.v1";
const CHANGED = "tako-ai-connected-before";
const NONE: ReadonlySet<string> = new Set();

export function parseConnectedBefore(raw: string | null | undefined): ReadonlySet<string> {
  if (!raw) return NONE;
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? new Set(list.filter((item): item is string => typeof item === "string")) : NONE;
  } catch { return NONE; }
}

let cache: { raw: string | null; set: ReadonlySet<string> } = { raw: null, set: NONE };

function snapshot(): ReadonlySet<string> {
  let raw: string | null = null;
  try { raw = savedHere().getItem(AI_CONNECTED_BEFORE_KEY); } catch {}
  if (raw !== cache.raw) cache = { raw, set: parseConnectedBefore(raw) };
  return cache.set;
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => { if (event.key === AI_CONNECTED_BEFORE_KEY || event.key === null) onChange(); };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGED, onChange);
  };
}

export function noteConnectedAis(instances: readonly InstanceInfo[]): void {
  const known = snapshot();
  const fresh = instances.filter((instance) => engineReady(instance) && !instance.snapshot.freeFallback && !known.has(instance.instanceId));
  if (fresh.length === 0) return;
  try { savedHere().setItem(AI_CONNECTED_BEFORE_KEY, JSON.stringify([...known, ...fresh.map((instance) => instance.instanceId)].sort())); } catch { return; }
  window.dispatchEvent(new Event(CHANGED));
}

export function disconnectedAi(instance: InstanceInfo, before: ReadonlySet<string>): boolean {
  return before.has(instance.instanceId) && !engineReady(instance) && !instance.unknownDriver;
}

export function useConnectedBefore(): ReadonlySet<string> {
  const here = useSyncExternalStore(subscribe, snapshot, () => NONE);
  return useOtherDevice() ? NONE : here;
}

export function useNoteConnectedAis(instances: readonly InstanceInfo[]): void {
  useEffect(() => { noteConnectedAis(instances); }, [instances]);
}
