import { useCallback, useRef, useState } from "react";

import type { SurfaceOpener } from "@/components/right-side/use-surface-opener";
import { openWait } from "@/components/sidebar-preview";
import { useLingering } from "@/hooks/use-lingering";
import { useReached } from "@/hooks/use-reached";
import { useComputerInUse } from "@/lib/computer-in-use";
import { outgrowsShortJob, screenWork, stillRuns, workStartedAt } from "@/lib/screen-work";
import { useStopPress } from "@/lib/stop-turn";
import { callView } from "@/lib/tool-call-view";
import { frontTab, sideShown } from "@/state/right-side";
import { useStore, type Bot, type Message } from "@/state/store";
import type { ComputerQuestion } from "../../../../packages/shared/computer-use";
import { toolSurfaceKind } from "../../../../packages/shared/tool-surface";

const TURN_AFTER_LOGIN_MS = 3_000;
const CHAT_FOLLOWS_MS = 500;

export type WorkState = "working" | "waiting" | "stopping" | "stop-failed";

export interface ComputerAtWork {
  bot: Bot;
  /** One of the person's computers; null for the bot's own. */
  device: ComputerQuestion | null;
  surface: "browser" | "computer";
  state: WorkState;
  step: string | undefined;
  change: string;
  stepRuns: boolean;
  liveIsShown: boolean;
  opens: SurfaceOpener | undefined;
  stop: () => void;
  onSeen: (seen: boolean) => void;
}

export interface ComputerCard {
  /** The question whose place the card takes, where this turn's work began with one. */
  cardInPlaceOf: string | undefined;
  /** Otherwise the first step on the screen, which the card stands under. */
  computerCardUnderId: string | undefined;
  cardStands: boolean;
  work: ComputerAtWork | null;
  seen: boolean;
}

function useLastWorkStart({ threadId, turnStartedAt }: Bot, messages: Message[], goesOn: boolean | undefined): number {
  const last = useRef({ threadId, at: Infinity });
  if (last.current.threadId !== threadId) last.current = { threadId, at: Infinity };
  if (goesOn) last.current.at = workStartedAt(messages, turnStartedAt ?? undefined) ?? Infinity;
  return last.current.at;
}

export function useComputerCard(bot: Bot, messages: Message[], openerOf: (surface: "browser" | "computer") => SurfaceOpener | undefined): ComputerCard {
  const { state, dispatch } = useStore();
  const using = useComputerInUse(bot);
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

  const lastUsed = useRef<{ startedAt: number; device: ComputerQuestion }>(undefined);
  if (using) lastUsed.current = { startedAt, device: using };
  const usedHere = lastUsed.current?.startedAt === startedAt ? lastUsed.current.device : undefined;
  const hadLogin = !bot.busy || startedAt !== bot.turnStartedAt;
  const isOnOwnComputer = (using === null || (using === undefined && hadLogin)) && !askedForDevice && !leftDevice && !usedHere;

  const [failedAt, setFailedAt] = useState<string | null>(null);
  const [outOfSight, setOutOfSight] = useState<number>();
  const onSeen = useCallback((seen: boolean) => setOutOfSight(seen ? undefined : startedAt), [startedAt]);
  const seenLately = useLingering(outOfSight !== startedAt, CHAT_FOLLOWS_MS);

  const change = `${newest?.id}:${newest?.tool?.ok}`;
  const device = using ?? (leftDevice ? null : (hadLogin && usedHere) || (allowed && (stepRuns || hadLogin) ? allowed.card!.computer! : null));
  const works = goesOn && newest && (device || isOnOwnComputer) && (allowed || longJob.current === first!.id);
  const side = state.rightSide, front = side && sideShown(side, bot.id) ? frontTab(side, bot.id) : undefined;
  const surface = toolSurfaceKind(newest?.tool?.name ?? "") ?? "computer";
  const words = newest && callView(newest.tool!, stepRuns);

  return {
    cardInPlaceOf: allowed?.id,
    computerCardUnderId: allowed ? undefined : first?.id,
    cardStands: Boolean(works),
    seen: seenLately,
    work: works ? {
      bot, device, surface, change, stepRuns, onSeen,
      state: pressed ? "stopping" : newest && failedAt === newest.id ? "stop-failed" : wait || bot.activity === "waiting-on-you" ? "waiting" : "working",
      step: words && [words.verb, words.target].filter(Boolean).join(" "),
      liveIsShown: (front?.kind === "browser" || front?.kind === "computer") && front.botId === bot.id,
      opens: openerOf(surface),
      stop: () => {
        setFailedAt(null);
        dispatch({ type: "interrupt", botId: bot.id, threadId: bot.threadId, onError: () => setFailedAt(newest.id) });
      },
    } : null,
  };
}
