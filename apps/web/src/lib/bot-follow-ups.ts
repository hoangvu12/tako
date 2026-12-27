import type { DeviceName } from "../../../../packages/shared/device-link";
import type { BotWaitView } from "../../../../packages/shared/waits";
import { nextWhen } from "./automations";
import { t } from "./i18n";
import { upperFirst } from "./lower-first";
import type { RoutineRun } from "./routines";
import { cancelRunAgain, useCancelWait, useOpenWaits } from "@/state/server-data/open-waits";

/** Something a bot set to happen later on its own, beside its routines: a wait it set (wait_until), or one more run of a
 * routine it asked for (trigger action=again). */
export type FollowUp =
  | { kind: "wait"; id: string; botId: string; name: string; at?: number; until: number; wait: BotWaitView }
  | { kind: "again"; id: string; botId: string; name: string; at: number; routineId: string };
export type WaitFollowUp = Extract<FollowUp, { kind: "wait" }>;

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
  const { value, failed, askAgain } = useOpenWaits();
  const wait = followUpsFor(EVERY_BOT, value?.waits ?? [], []).find((item): item is WaitFollowUp => item.kind === "wait" && item.id === id);
  return { wait, loaded: value !== null, failed, retry: askAgain };
}

export function useCancelFollowUp(): (item: FollowUp) => Promise<void> {
  const cancelWait = useCancelWait();
  return ({ kind, id }) => (kind === "wait" ? cancelWait(id) : cancelRunAgain(id));
}

export function useBotFollowUps(whose: string | typeof EVERY_BOT, runs: readonly RoutineRun[]): { followUps: FollowUp[]; missing: readonly DeviceName[]; failed: boolean; retry: () => Promise<void> } {
  const { value, failed, askAgain } = useOpenWaits();
  return { followUps: followUpsFor(whose, value?.waits ?? [], runs), missing: value?.missing ?? [], failed, retry: askAgain };
}
