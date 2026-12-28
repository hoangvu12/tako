import { useEffect } from "react";
import { engineReady } from "@/components/organisms/engines/EngineLibrary";
import { useOtherDevice } from "@/lib/other-device";
import type { InstanceInfo } from "@/state/store";
import { savedList } from "./starred-models";

export const AI_CONNECTED_BEFORE_KEY = "tako.aiConnectedBefore.v1";
const NONE: ReadonlySet<string> = new Set();

export function parseConnectedBefore(raw: string | null | undefined): ReadonlySet<string> {
  if (!raw) return NONE;
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? new Set(list.filter((item): item is string => typeof item === "string")) : NONE;
  } catch { return NONE; }
}

const connectedBefore = savedList(AI_CONNECTED_BEFORE_KEY, "tako-ai-connected-before", parseConnectedBefore);

export function noteConnectedAis(instances: readonly InstanceInfo[]): void {
  const known = connectedBefore.snapshot();
  const fresh = instances.filter((instance) => engineReady(instance) && !instance.snapshot.freeFallback && !known.has(instance.instanceId));
  if (fresh.length === 0) return;
  connectedBefore.save([...known, ...fresh.map((instance) => instance.instanceId)].sort());
}

export function disconnectedAi(instance: InstanceInfo, before: ReadonlySet<string>): boolean {
  return before.has(instance.instanceId) && !engineReady(instance) && !instance.unknownDriver;
}

export function useConnectedBefore(): ReadonlySet<string> {
  const here = connectedBefore.useList();
  return useOtherDevice() ? NONE : here;
}

export function useNoteConnectedAis(instances: readonly InstanceInfo[]): void {
  useEffect(() => { noteConnectedAis(instances); }, [instances]);
}
