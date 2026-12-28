import { useState } from "react";
import { useStore, type Bot } from "@/state/store";
import { allowAllCovers, isAppRequest } from "@/lib/allow-all";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useAnswerFailed } from "@/lib/use-answer-failed";
import { ChevronLeft, ChevronRight } from "@/icons";
import { DraftCard, isDraftCard } from "./DraftCard";
import { ELEVATED_CARD } from "@/components/atoms/elevated";
import { PendingApprovalActions, PendingApprovalPanel, type Pending } from "./PendingApproval";

type ArrowSpace = "inside" | "beside" | undefined;

interface Place {
  requestId: string;
  index: number;
  arrowSpace: ArrowSpace;
}

export function useShownApproval(waiting: Pending[], threadId: string, botId: string | undefined) {
  const { dispatch } = useStore();
  const answerFailed = useAnswerFailed();
  const [place, setPlace] = useState<Place>();
  const [run, setRun] = useState<{ requests: Pending[]; unanswered: ReadonlySet<string> }>();
  const running = run !== undefined && waiting.some(({ requestId }) => run.unanswered.has(requestId));
  const requests = running ? run.requests : waiting;
  const found = requests.findIndex(({ requestId }) => requestId === place?.requestId);
  const index = found >= 0 ? found : Math.max(0, Math.min(place?.index ?? 0, requests.length - 1));
  const shown = requests.at(index);
  const covers = shown ? allowAllCovers(shown, requests) : [];
  const stillShown = shown !== undefined && place?.requestId === shown.requestId;
  const keptSpace: ArrowSpace = stillShown || place?.arrowSpace ? place?.arrowSpace : requests.some(({ message }) => isAppRequest(message)) ? "beside" : undefined;
  const arrowSpace: ArrowSpace = covers.length > 0 ? "inside" : keptSpace;
  if (!shown && place) setPlace(undefined);
  else if (shown && (!stillShown || place.index !== index || place.arrowSpace !== arrowSpace)) {
    setPlace({ requestId: shown.requestId, index, arrowSpace });
  }

  const allowAll = (allowed: readonly Pending[]) => {
    setRun({ requests, unanswered: new Set(allowed.map(({ requestId }) => requestId)) });
    for (const { requestId, message } of allowed) {
      dispatch({
        type: "decideRequest", threadId, requestId, behavior: "allow",
        onError: (_, showBanner) => {
          setRun((current) => current && { ...current, unanswered: new Set([...current.unanswered].filter((id) => id !== requestId)) });
          setPlace((current) => current && { ...current, requestId });
          answerFailed({ botId, threadId, messageId: message.id }, showBanner);
        },
      });
    }
  };

  return {
    shown,
    running,
    arrowSpace,
    allowAll: covers.length ? { covers, run: allowAll } : undefined,
    pager: requests.length > 1 && shown
      ? <ApprovalPager index={index} count={requests.length} disabled={running} onGo={(to) => setPlace({ requestId: requests[to]!.requestId, index: to, arrowSpace })} />
      : undefined,
  };
}

const ARROW = "flex size-7 shrink-0 items-center justify-center rounded-full text-ink-secondary transition-colors duration-[120ms] ease-out enabled:hover:bg-ink/[0.08] enabled:hover:text-ink disabled:text-ink/[0.28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:size-11";

function ApprovalPager({ index, count, disabled, onGo }: { index: number; count: number; disabled: boolean; onGo(index: number): void }) {
  return (
    <div className="-ms-1.5 me-auto flex items-center gap-1">
      <button type="button" aria-label={t("approval.pager.previous")} title={t("approval.pager.previous")} disabled={disabled || index === 0} onClick={() => onGo(index - 1)} className={ARROW}>
        <ChevronLeft size={18} aria-hidden="true" className="relative top-[0.5px] rtl:-scale-x-100" />
      </button>
      <span aria-live="polite" className="relative top-px whitespace-nowrap text-[13px] leading-[18px] tabular-nums text-ink-secondary">{t("approval.position", { index: index + 1, count })}</span>
      <button type="button" aria-label={t("approval.pager.next")} title={t("approval.pager.next")} disabled={disabled || index === count - 1} onClick={() => onGo(index + 1)} className={ARROW}>
        <ChevronRight size={18} aria-hidden="true" className="relative top-[0.5px] rtl:-scale-x-100" />
      </button>
    </div>
  );
}

export function ApprovalDock({ approval: { shown, running, arrowSpace, allowAll, pager }, threadId, bot, onCancelTurn }: {
  approval: ReturnType<typeof useShownApproval>; threadId: string; bot: Bot | undefined; onCancelTurn: () => void;
}) {
  if (!shown) return null;
  if (isDraftCard(shown.message.card)) {
    return (
      <fieldset data-approval-dock="" disabled={running} className="mb-2 min-w-0">
        <DraftCard pending={shown} threadId={threadId} bot={bot} pager={pager} />
      </fieldset>
    );
  }
  const actions = { pending: shown, threadId, bot, onCancelTurn };
  return (
    <div data-approval-dock="" className={cn("mb-2 overflow-hidden rounded-[24px] shadow-[0_10px_32px_-14px_rgb(24_24_32/0.28),0_1px_3px_rgb(24_24_32/0.06)]", ELEVATED_CARD)}>
      <PendingApprovalPanel
        pending={shown}
        botName={bot?.name}
        asker={bot}
        bot={bot}
        pager={pager}
        actions={
          <fieldset disabled={running} className="flex min-w-0 grow flex-wrap items-center justify-end gap-2">
            <PendingApprovalActions part="primary" {...actions} allowAll={allowAll} arrowSpace={arrowSpace} />
          </fieldset>
        }
        more={<PendingApprovalActions part="more" {...actions} />}
      />
    </div>
  );
}
