import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import type { SurfaceOpener } from "@/components/organisms/right-side/use-surface-opener";
import { openWait } from "@/components/organisms/sidebar/sidebar-preview";
import { useLingering } from "@/hooks/use-lingering";
import { useReached } from "@/hooks/use-reached";
import { useComputerInUse } from "@/state/server-data/computer-in-use";
import { outgrowsShortJob, screenWork, stillRuns, workStartedAt } from "@/lib/screen-work";
import { useStopPress } from "@/lib/stop-turn";
import { callView } from "@/lib/tool-call-view";
import { frontTab, sideShown } from "@/state/right-side";
import { useStore, type Bot, type Message } from "@/state/store";
import type { ComputerInUse, ComputerQuestion } from "../../../../packages/shared/computer-use";
import { toolSurfaceKind } from "../../../../packages/shared/tool-surface";

const TURN_AFTER_LOGIN_MS = 3_000;

export type WorkState = "working" | "waiting" | "stopping" | "stop-failed";

type DeviceAtWork = ComputerQuestion & Partial<Pick<ComputerInUse, "watch">>;

export interface ComputerAtWork {
  bot: Bot;
  device: DeviceAtWork | null;
  rentedName: string | undefined;
  surface: "browser" | "computer";
  state: WorkState;
  step: string | undefined;
  change: string;
  stepRuns: boolean;
  liveIsShown: boolean;
  opens: SurfaceOpener | undefined;
  stop: () => void;
}

export interface ComputerCard {
  cardInPlaceOf: string | undefined;
  computerCardUnderId: string | undefined;
  cardStands: boolean;
  work: ComputerAtWork | null;
}

const atWork = new Map<string, ComputerAtWork>();
const watchers = new Set<() => void>();
const watch = (watcher: () => void) => { watchers.add(watcher); return () => { watchers.delete(watcher); }; };

function publish(threadId: string, work: ComputerAtWork | null) {
  if (work) atWork.set(threadId, work);
  else if (!atWork.delete(threadId)) return;
  for (const watcher of watchers) watcher();
}

export function useWorkShownInOpenChat(threadId: string | undefined): ComputerAtWork | null {
  return useSyncExternalStore(watch, () => (threadId && atWork.get(threadId)) || null, () => null);
}

function useLastWorkStart({ threadId, turnStartedAt }: Bot, messages: Message[], goesOn: boolean | undefined): number {
  const last = useRef({ threadId, at: Infinity });
  if (last.current.threadId !== threadId) last.current = { threadId, at: Infinity };
  if (goesOn) last.current.at = workStartedAt(messages, turnStartedAt ?? undefined) ?? Infinity;
  return last.current.at;
}

export function useComputerCard(bot: Bot, messages: Message[], openerOf: (surface: "browser" | "computer") => SurfaceOpener | undefined): ComputerCard {
  const { state, dispatch } = useStore();
  const inUse = useComputerInUse(bot);
  const using = inUse?.deviceId === null ? null : inUse && { ...inUse, deviceId: inUse.deviceId };
  const pressed = Boolean(useStopPress(bot.threadId));
  const wait = openWait(bot, messages);
  const waitsForLogin = !bot.busy && !pressed && (wait?.kind === "password" || wait?.kind === "sign-in");
  const nextTurnComes = useLingering(waitsForLogin, TURN_AFTER_LOGIN_MS) && !pressed;
  const goesOn = bot.busy || nextTurnComes;
  const startedAt = useLastWorkStart(bot, messages, goesOn);
  const { steps, allowed, askedForDevice, leftDevice } = screenWork(messages, startedAt);
  const first = steps[0], newest = steps.at(-1), stepRuns = stillRuns(newest);

  const workedLong = useReached(outgrowsShortJob(steps));
  const longJob = useRef<string>(undefined);
  if (first && workedLong) longJob.current = first.id;

  const lastUsed = useRef<{ threadId: string; startedAt: number; device: DeviceAtWork | null; name: string }>(undefined);
  if (inUse) lastUsed.current = { threadId: bot.threadId, startedAt, device: using ?? null, name: inUse.name };
  const last = lastUsed.current?.threadId === bot.threadId && lastUsed.current.startedAt >= startedAt ? lastUsed.current : undefined;
  const usedHere = last?.device;
  const hadLogin = !bot.busy || startedAt !== bot.turnStartedAt;
  const isOnRented = inUse?.deviceId === null;
  const isOnOwnComputer = isOnRented || ((using === null || (using === undefined && hadLogin)) && !askedForDevice && !leftDevice && !usedHere);

  const [failedAt, setFailedAt] = useState<string | null>(null);

  const change = `${newest?.id}:${newest?.tool?.ok}`;
  const device: DeviceAtWork | null = using ?? (isOnRented || leftDevice ? null : (hadLogin && usedHere) || (allowed && (stepRuns || hadLogin) ? allowed.card!.computer! : null));
  const rentedName = last?.device === null ? last.name : undefined;
  const works = goesOn && newest && (device || isOnOwnComputer) && (allowed || longJob.current === first!.id);
  const side = state.rightSide, front = side && sideShown(side, bot.id) ? frontTab(side, bot.id) : undefined;
  const surface = toolSurfaceKind(newest?.tool?.name ?? "") ?? "computer";
  const words = newest && callView(newest.tool!, stepRuns);

  const work: ComputerAtWork | null = works ? {
      bot, device, rentedName, surface, change, stepRuns,
      state: pressed ? "stopping" : newest && failedAt === newest.id ? "stop-failed" : wait || bot.activity === "waiting-on-you" ? "waiting" : "working",
      step: words && [words.verb, words.target].filter(Boolean).join(" "),
      liveIsShown: (front?.kind === "browser" || front?.kind === "computer") && front.botId === bot.id,
      opens: openerOf(surface),
      stop: () => {
        setFailedAt(null);
        dispatch({ type: "interrupt", botId: bot.id, threadId: bot.threadId, onError: () => setFailedAt(newest.id) });
      },
    } : null;
  const shown = useRef(work);
  shown.current = work;
  const { threadId } = bot;
  useEffect(() => {
    publish(threadId, shown.current);
    return () => publish(threadId, null);
  }, [threadId, work?.state, work?.surface, work?.device?.deviceId, work?.rentedName, work?.change]);
  return { cardInPlaceOf: allowed?.id, computerCardUnderId: allowed ? undefined : first?.id, cardStands: Boolean(works), work };
}
