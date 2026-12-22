import { useCallback, useSyncExternalStore } from "react";

import type { DeviceName, MissingDevices } from "../../../../packages/shared/device-link";
import type { BotWaitView } from "../../../../packages/shared/waits";
import { nextWhen } from "./automations";
import { t } from "./i18n";
import { listenLiveFrames } from "./live-events";
import { upperFirst } from "./lower-first";
import type { RoutineRun } from "./routines";
import { api } from "@/state/store";

/** Something a bot set to happen later on its own, beside its routines: a wait it set (wait_until), or one more run of a
 * routine it asked for (trigger action=again). */
export type FollowUp =
  | { kind: "wait"; id: string; botId: string; name: string; at?: number; until: number }
  | { kind: "again"; id: string; botId: string; name: string; at: number };

interface OpenWaits { waits: readonly BotWaitView[]; missing: readonly DeviceName[]; failed: boolean }
let open: OpenWaits = { waits: [], missing: [], failed: false };
let loading: Promise<void> | null = null;
let again = false;
const listeners = new Set<() => void>();

function load(): Promise<void> {
  if (loading) { again = true; return loading; }
  loading = api<{ waits?: unknown } & MissingDevices>("/api/waits")
    .then(({ waits, missingDevices = [] }) => { open = { waits: Array.isArray(waits) ? waits as BotWaitView[] : [], missing: missingDevices, failed: false }; })
    .catch(() => { open = { ...open, failed: true }; })
    .finally(() => {
      loading = null;
      for (const listener of listeners) listener();
      if (again) { again = false; void load(); }
    });
  return loading;
}

let unlisten: (() => void) | null = null;
const WAITS_CHANGED: ReadonlySet<string> = new Set(["waits", "automations.stale"]);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  if (listeners.size === 1) {
    unlisten = listenLiveFrames({ onFrame: (frame) => { if (WAITS_CHANGED.has(frame.kind)) void load(); }, onMissedFrames: () => void load() });
    void load();
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) { unlisten?.(); unlisten = null; }
  };
};
const current = () => open;

export const EVERY_BOT = Symbol("every bot");

export function followUpsFor(whose: string | typeof EVERY_BOT, open: readonly BotWaitView[], runs: readonly RoutineRun[]): FollowUp[] {
  const items: FollowUp[] = [
    ...open.filter((wait) => whose === EVERY_BOT || wait.botId === whose)
      .map((wait): FollowUp => ({ kind: "wait", id: wait.id, botId: wait.botId, name: wait.label, ...(wait.at !== undefined ? { at: wait.at } : {}), until: wait.until })),
    ...runs.filter((run) => (whose === EVERY_BOT || run.botId === whose) && run.status === "queued" && run.againOf)
      .map((run): FollowUp => ({ kind: "again", id: run.id, botId: run.botId, name: run.routineName, at: run.scheduledFor })),
  ];
  const when = (item: FollowUp) => item.at ?? (item.kind === "wait" ? item.until : 0);
  return items.sort((a, b) => when(a) - when(b));
}

export function followUpWhen(item: FollowUp): string {
  return upperFirst(item.kind === "wait" && item.at === undefined ? t("botPanel.followUp.until", { when: nextWhen(item.until) }) : nextWhen(item.at!));
}

export function useBotFollowUps(whose: string | typeof EVERY_BOT, runs: readonly RoutineRun[]): { followUps: FollowUp[]; missing: readonly DeviceName[]; failed: boolean; retry: () => Promise<void>; cancel: (item: FollowUp) => Promise<void> } {
  const { waits, missing, failed } = useSyncExternalStore(subscribe, current, current);
  const cancel = useCallback(async (item: FollowUp) => {
    await api(item.kind === "wait" ? `/api/waits/${item.id}/cancel` : `/api/routine-runs/${item.id}/cancel`, { method: "POST" });
    if (item.kind === "wait") await load();
  }, []);
  return { followUps: followUpsFor(whose, waits, runs), missing, failed, retry: load, cancel };
}
