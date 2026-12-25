import { useSyncExternalStore } from "react";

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
  | { kind: "wait"; id: string; botId: string; name: string; at?: number; until: number; wait: BotWaitView }
  | { kind: "again"; id: string; botId: string; name: string; at: number; routineId: string };
export type WaitFollowUp = Extract<FollowUp, { kind: "wait" }>;

interface OpenWaits { waits: readonly BotWaitView[]; missing: readonly DeviceName[]; failed: boolean; loaded: boolean }
let open: OpenWaits = { waits: [], missing: [], failed: false, loaded: false };
let loading: Promise<void> | null = null;
let again = false;
const listeners = new Set<() => void>();

function load(): Promise<void> {
  if (loading) { again = true; return loading; }
  loading = api<{ waits?: unknown } & MissingDevices>("/api/waits")
    .then(({ waits, missingDevices = [] }) => { open = { waits: Array.isArray(waits) ? waits as BotWaitView[] : [], missing: missingDevices, failed: false, loaded: true }; })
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
      .map((wait): FollowUp => ({ kind: "wait", id: wait.id, botId: wait.botId, name: wait.label, ...(wait.waitsFor.kind === "time" ? { at: wait.waitsFor.at } : {}), until: wait.until, wait })),
    ...runs.filter((run) => (whose === EVERY_BOT || run.botId === whose) && run.status === "queued" && run.againOf)
      .map((run): FollowUp => ({ kind: "again", id: run.id, botId: run.botId, name: run.routineName, at: run.scheduledFor, routineId: run.routineId })),
  ];
  const when = (item: FollowUp) => item.at ?? (item.kind === "wait" ? item.until : 0);
  return items.sort((a, b) => when(a) - when(b));
}

export function followUpWhen(item: FollowUp): string {
  return upperFirst(item.kind === "wait" && item.at === undefined ? t("botPanel.followUp.until", { when: nextWhen(item.until) }) : nextWhen(item.at!));
}

export function useWait(id: string | null): { wait: WaitFollowUp | undefined; loaded: boolean; failed: boolean; retry: () => Promise<void> } {
  const { waits, loaded, failed } = useSyncExternalStore(subscribe, current, current);
  const wait = followUpsFor(EVERY_BOT, waits, []).find((item): item is WaitFollowUp => item.kind === "wait" && item.id === id);
  return { wait, loaded, failed, retry: load };
}

export async function cancelFollowUp(item: FollowUp): Promise<void> {
  await api(item.kind === "wait" ? `/api/waits/${item.id}/cancel` : `/api/routine-runs/${item.id}/cancel`, { method: "POST" });
  if (item.kind === "wait") await load();
}

export function useBotFollowUps(whose: string | typeof EVERY_BOT, runs: readonly RoutineRun[]): { followUps: FollowUp[]; missing: readonly DeviceName[]; failed: boolean; retry: () => Promise<void> } {
  const { waits, missing, failed } = useSyncExternalStore(subscribe, current, current);
  return { followUps: followUpsFor(whose, waits, runs), missing, failed, retry: load };
}
