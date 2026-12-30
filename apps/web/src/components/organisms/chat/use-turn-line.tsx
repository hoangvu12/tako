import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { useSurfaceOpener } from "@/components/organisms/right-side/use-surface-opener";
import { useLandedReply } from "@/hooks/use-landed-reply";
import { useLingering } from "@/hooks/use-lingering";
import { STATUS_MOUNT_MS, useReached } from "@/hooks/use-reached";
import { stepsSinceAsk } from "@/lib/advanced-turns";
import { cn } from "@/lib/cn";
import { poolWords, TYPING_PHASE } from "@/lib/friendly-activity";
import { useGreetingPending } from "@/lib/greeting-pending";
import { activeLocale, t } from "@/lib/i18n";
import { useNotesWork } from "@/lib/notes-arrival";
import { lastNonReceipt } from "@/lib/receipts";
import { lifeDraw } from "@/lib/reply-life";
import { teammatesWorkingLabel } from "@/lib/started-work";
import { personStoppedLastTurn } from "@/lib/stop-tail";
import { phoneApp } from "@/lib/store-app";
import { lineBackAfterReplyMs, replyHidesLine, sendNotYetDelivered, showWorkingDots } from "@/lib/turn-tail";
import { useOffline } from "@/mobile/network";
import { needsNoNetwork } from "@/lib/server-machine";
import { useLiveReplyActive } from "@/state/live-reply";
import { waitsForNetwork } from "@/state/network-wait";
import { followSentTurn, useSentTurn } from "@/state/sent-turn";
import { useStore, type Bot, type Message } from "@/state/store";
import { useTurnLive } from "@/state/turn-status";
import { isBotTextRow, quietRow, SIMPLE_STACKED } from "./chat-bubble";
import { STATUS_EXIT_MS, TurnPresence } from "./TurnPresence";
import { useTurnNow } from "./use-turn-now";
import { WorkingMascot } from "./WorkingMascot";

export interface TurnLine {
  line: ReactNode;
  isUnderBubble: boolean;
  hasSlot: boolean;
  anchorId: string | null;
  lastShownRow: Message | undefined;
  turnBusy: boolean;
  greetingWritten: boolean;
  keepsRoomForSend: boolean;
  saysStopped: boolean;
}

export function useTurnLine({ bot, messages, windowed, lastTyped, showsRows, showToolCalls, busy, stopCut, typing, surfaceOpener, rowsAfterLastShown }: {
  bot: Bot;
  messages: Message[];
  windowed: Message[];
  lastTyped: Message | undefined;
  showsRows: boolean;
  showToolCalls: boolean;
  busy: boolean;
  stopCut: boolean;
  typing: boolean;
  surfaceOpener: ReturnType<typeof useSurfaceOpener>;
  rowsAfterLastShown: (lastShown: Message) => boolean;
}): TurnLine {
  const { state } = useStore();
  const { threadId } = bot;
  const chatKey = `${bot.id}:${threadId ?? ""}`;
  const onPhone = phoneApp();
  const live = useTurnLive(threadId);
  const lastMessage = lastNonReceipt(messages);
  const lastForLine = useMemo(() => lastMessage?.tool?.rescue ? lastNonReceipt(messages.filter((m) => !m.tool?.rescue)) : lastMessage, [messages, lastMessage]);
  const now = useTurnNow(messages, lastForLine, live);

  const sent = useSentTurn(threadId);
  useEffect(() => { if (threadId) followSentTurn(threadId, Boolean(bot.busy)); }, [threadId, bot.busy]);
  const isSending = sent?.phase === "sending";
  const turnBusy = busy || isSending;
  const turnStartedAt = sent?.at ?? bot.turnStartedAt;
  const [busyMark, setBusyMark] = useState<{ chat: string; at: number } | null>(null);
  useEffect(() => {
    setBusyMark(turnBusy ? { chat: chatKey, at: turnStartedAt ?? Date.now() } : null);
  }, [turnBusy, chatKey, turnStartedAt]);
  const busySince = busyMark?.chat === chatKey ? busyMark.at : null;
  const seed = `${chatKey}:${busySince ?? ""}`;

  const landed = useLandedReply(chatKey, messages, lineBackAfterReplyMs(onPhone));
  const sendOnItsWay = onPhone && !bot.busy && sendNotYetDelivered(isSending, lastTyped);
  const waiting = turnBusy && bot.activity !== "waiting-on-you" && showWorkingDots(turnBusy, lastMessage, isSending ? false : live.ended)
    && !replyHidesLine(landed.sinceMs, now.phase, onPhone) && !sendOnItsWay;
  const mountDelay = sent ? 0 : lifeDraw(seed, "mount", STATUS_MOUNT_MS);
  const mountDue = useReached(!turnBusy ? null : turnStartedAt && messages.length > 0 ? turnStartedAt + mountDelay : 0);

  const networkWait = waitsForNetwork(messages, useOffline() && !needsNoNetwork(state.connected));
  const teammatesWorking = !bot.busy && Boolean(bot.waitingForTeammates);
  const importing = useNotesWork(bot.id);
  const greetingWritten = useGreetingPending(threadId, showsRows);
  const visible = !stopCut && (greetingWritten || typing || (waiting && mountDue) || teammatesWorking || Boolean(importing) || networkWait);
  const lingers = useLingering(visible, STATUS_EXIT_MS);

  const lastShownRow = windowed.findLast((message) => !quietRow(message, showToolCalls));
  const endsInBubble = Boolean(lastShownRow && isBotTextRow(lastShownRow, bot.id));
  const isUnderBubble = endsInBubble && !rowsAfterLastShown(lastShownRow!);
  const [rowUnderLine, setRowUnderLine] = useState<string>();
  if (visible && rowUnderLine !== lastShownRow?.id) setRowUnderLine(lastShownRow?.id);
  const replyTookLine = !visible && endsInBubble && lastShownRow?.id !== rowUnderLine;
  const shown = lingers && !replyTookLine;

  const [keptLabel, setKeptLabel] = useState<{ chat: string; seed: string; label?: string }>({ chat: chatKey, seed });
  const startsAnew = keptLabel.chat !== chatKey || ((turnBusy || busySince !== null) && keptLabel.seed !== seed);
  const label = live.label ?? (startsAnew ? undefined : keptLabel.label);
  if (startsAnew || label !== keptLabel.label) setKeptLabel({ chat: startsAnew ? chatKey : keptLabel.chat, seed: startsAnew ? seed : keptLabel.seed, label });

  const streamingReply = useLiveReplyActive(threadId);
  const writing = !stopCut && (streamingReply || live.status?.activity === "reply" || typing);
  const locale = activeLocale();
  const typingPhrases = useMemo(() => poolWords("typing"), [locale]);
  const importOnly = importing && !turnBusy ? importing : undefined;
  const ownWords = networkWait ? t("mobile.chat.waitingForConnection") : teammatesWorking ? teammatesWorkingLabel(state.bots, bot) : importOnly;
  const stepsSayIt = showToolCalls && turnBusy && stepsSinceAsk(messages);
  const hasSlot = windowed.length > 0 || busy;

  return {
    line: shown && (!stepsSayIt || live.lastSurface) && (
      <TurnPresence
        key={`${chatKey}|${locale}`}
        avatar={<WorkingMascot bot={bot} size={onPhone ? 24 : 26} />}
        className={cn(!hasSlot && isUnderBubble && SIMPLE_STACKED)}
        label={ownWords}
        visible={visible}
        opens={live.lastSurface && surfaceOpener?.(live.lastSurface)}
        {...now}
        phrases={networkWait || teammatesWorking || importOnly ? undefined : writing ? typingPhrases : label ? [label] : now.phrases}
        phase={writing ? TYPING_PHASE : label ? `label:${label}` : now.phase}
        seed={seed}
        since={busySince ?? (turnBusy ? turnStartedAt ?? null : null)}
      />
    ),
    isUnderBubble,
    hasSlot,
    anchorId: isUnderBubble && shown ? lastShownRow?.id ?? null : null,
    lastShownRow,
    turnBusy,
    greetingWritten,
    keepsRoomForSend: sendOnItsWay && !shown,
    saysStopped: stopCut && !personStoppedLastTurn(messages) && !shown,
  };
}
