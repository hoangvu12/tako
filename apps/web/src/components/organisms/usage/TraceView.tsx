import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "@/icons";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { traceRootTitle } from "@/lib/usage-trace";
import { ApiError } from "@/state/api";
import { useRun } from "@/state/server-data/usage";
import { Button } from "@/components/atoms/Button";
import { NotRefreshed } from "@/components/molecules/NotRefreshed";
import { formCloseCls } from "@/components/molecules/GrokDialog";
import { LiveBadge, StatStrip, totalsComing, TraceFrame, TraceWaterfall } from "./TraceWaterfall";

function useSecondHand(isTicking: boolean, setBy: unknown): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!isTicking) return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(tick);
  }, [isTicking, setBy]);
  return now;
}

const isUnknownRun = (why: Error | null) => why instanceof ApiError && why.status === 404;

function RunNotLoaded({ why, onRetry }: { why: Error; onRetry: () => void }) {
  return (
    <div className="flex items-center gap-2 px-5 py-4 text-label text-ink-secondary">
      <span role="alert" className="min-w-0 flex-1">{isUnknownRun(why) ? t("trace.missing") : t("trace.error", { error: friendlyError(why) })}</span>
      {!isUnknownRun(why) && <Button size="row" onClick={onRetry}>{t("common.tryAgain")}</Button>}
    </div>
  );
}

export function TraceView({ id, at, actions }: { id: string; at?: number; actions?: ReactNode }) {
  const { value, failed, whyFailed, askAgain } = useRun(id, at);
  const detail = isUnknownRun(whyFailed) ? null : value;
  const isLive = detail?.root.running === true;
  const now = useSecondHand(isLive, detail);
  return (
    <TraceFrame title={detail ? traceRootTitle(detail.root) : whyFailed ? "" : t("trace.loading")} isBusy={!detail && !whyFailed} actions={(
      <>
        <NotRefreshed of={{ value: detail, failed, askAgain }} />
        {isLive && <LiveBadge />}
        {actions}
      </>
    )}>
      {detail ? <TraceWaterfall key={id} detail={detail} now={now} /> : whyFailed ? <RunNotLoaded why={whyFailed} onRetry={() => void askAgain()} /> : <StatStrip items={totalsComing(t("trace.stat.duration"))} />}
    </TraceFrame>
  );
}

export function TraceDialog({ id, at, onClose }: { id: string; at?: number; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-scrim p-3 pt-[max(0.75rem,var(--caption-top,0px))] sm:p-8 sm:pt-[max(2rem,var(--caption-top,0px))]"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div role="dialog" aria-modal="true" aria-label={t("trace.title")} className="w-full max-w-[1100px] shadow-2xl">
        <TraceView id={id} at={at} actions={(
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t("trace.close")}
            className={formCloseCls}
          >
            <X size={16} />
          </button>
        )} />
      </div>
    </div>,
    document.body,
  );
}
