import { memo, type CSSProperties, type HTMLAttributes, type ReactNode, type RefObject } from "react";
import { Button } from "@/components/atoms/Button";
import { TranscriptCardSlot } from "@/components/molecules/TranscriptCardSlot";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { usePhoneLayout } from "@/lib/use-media-query";
import { SIMPLE_STACKED } from "./chat-bubble";
import { useRedrawInANewLanguage } from "./chat-language";
import { FailedReplyCard } from "./FailedReplyCard";
import { useStartedPillShown } from "./StartedWork";
import type { TurnLine } from "./use-turn-line";

const TRAILING_GAP = 44;
const STATUS_SLOT = 40;

export function ChatTranscript({ label, loading, dockPad, hasStatusSlot, scrollRef, clipRef, transcriptRef, scrollHandlers, children }: {
  label: string;
  loading: boolean;
  dockPad: CSSProperties["scrollPaddingBottom"];
  hasStatusSlot: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
  clipRef: RefObject<HTMLDivElement | null>;
  transcriptRef: RefObject<HTMLDivElement | null>;
  scrollHandlers: HTMLAttributes<HTMLDivElement>;
  children: ReactNode;
}) {
  const phone = usePhoneLayout();
  return (
    <div
      ref={scrollRef}
      className={cn("glass-scroller h-full overflow-x-hidden overflow-y-auto overscroll-y-contain px-4 [overflow-anchor:none]", !phone && "[scrollbar-gutter:stable]")}
      style={{ scrollPaddingBottom: dockPad }}
      {...scrollHandlers}
    >
      <div ref={clipRef}>
        <div
          ref={transcriptRef}
          data-simple-rows=""
          className="glass-scroller-content chat-column relative flex w-full transition-none flex-col gap-4 rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          data-dock-pad=""
          style={{ paddingBottom: `calc(${dockPad} + ${TRAILING_GAP - (hasStatusSlot ? STATUS_SLOT : 0)}px)` }}
          role="log"
          aria-busy={loading || undefined}
          tabIndex={0}
          aria-live="off"
          aria-label={label}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

export function EarlierRows({ loading, sentinel }: { loading: boolean; sentinel: RefObject<HTMLDivElement | null> | undefined }) {
  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-3 text-xs text-ink-tertiary">
        <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        <span>{t("chat.loadingEarlier")}</span>
      </div>
    );
  }
  return sentinel ? <div ref={sentinel} className="h-2 w-full pointer-events-none" aria-hidden="true" /> : null;
}

export function LaterRows({ count, onShow }: { count: number; onShow: () => void }) {
  if (count === 0) return null;
  return (
    <div className="mb-10 flex justify-center">
      <Button size="row" onClick={onShow}>{t("chat.showLater", { count })}</Button>
    </div>
  );
}

export const FailedReply = memo(function FailedReply(card: Parameters<typeof FailedReplyCard>[0]) {
  useRedrawInANewLanguage();
  return <TranscriptCardSlot><FailedReplyCard {...card} /></TranscriptCardSlot>;
});

export const PillClearance = memo(function PillClearance({ threadId, besideComputer }: { threadId: string; besideComputer: boolean }) {
  const shown = useStartedPillShown(threadId) || besideComputer;
  return <TranscriptCardSlot>{shown && <div data-pill-clearance="" className={phoneApp() ? "h-6" : "h-3"} />}</TranscriptCardSlot>;
});

export function TurnStatus({ line, hasSlot, isUnderBubble, keepsRoomForSend, saysStopped }: TurnLine) {
  return (
    <div className={hasSlot ? cn("turn-status-slot h-9 shrink-0", isUnderBubble && SIMPLE_STACKED) : "contents"}>
      {line}
      {keepsRoomForSend && <div aria-hidden data-send-room className="h-9" />}
      {saysStopped && (
        <div data-turn-stopped role="status" className={cn("turn-stopped flex h-9 items-center ps-3 text-[13px] text-ink-tertiary", !hasSlot && isUnderBubble && SIMPLE_STACKED)}>
          {t("chat.turnStopped")}
        </div>
      )}
    </div>
  );
}
