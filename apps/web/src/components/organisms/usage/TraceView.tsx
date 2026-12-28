import { useEffect, useState, type ReactNode } from "react";
import { X } from "@/icons";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { friendlyError } from "@/lib/plain-error";
import { traceRootTitle } from "@/lib/usage-trace";
import { ApiError } from "@/state/api";
import { useRun } from "@/state/server-data/usage";
import { Button } from "@/components/atoms/Button";
import { NotRefreshed } from "@/components/molecules/NotRefreshed";
import { IconButton } from "@/components/atoms/IconButton";
import { DRAWER_CLOSE } from "@/components/molecules/drawer-look";
import { Window } from "@/components/molecules/Window";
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
    <div className="flex items-center gap-2 px-5 py-4 text-label text-ink-secondary drawer:text-lead">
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

const ONE_SURFACE_IN_A_DRAWER = "drawer:[&>section]:rounded-none drawer:[&>section]:border-0 drawer:[&>section]:bg-transparent drawer:[&_dl>div]:px-5 drawer:[&_header]:min-h-13 drawer:[&_header]:border-0 drawer:[&_header]:pb-2 drawer:[&_header]:pe-4 drawer:[&_header]:pt-1.5 drawer:[&_header>svg]:hidden drawer:[&_header>span:first-of-type]:text-title";

export function TraceDialog({ id, at, onClose }: { id: string; at?: number; onClose: () => void }) {
  return (
    <Window size="fit" aria-label={t("trace.title")} onClose={onClose} className="w-[calc(100%-32px)] bg-card drawer:w-full drawer:bg-(--window-page)">
      <div className={cn("min-h-0 overflow-y-auto overscroll-contain drawer:pb-(--window-end)", ONE_SURFACE_IN_A_DRAWER)}>
        <TraceView id={id} at={at} actions={<IconButton data-autofocus="" label={t("trace.close")} onClick={onClose} className={DRAWER_CLOSE}><X size={16} /></IconButton>} />
      </div>
    </Window>
  );
}
