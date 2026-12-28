import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { contextShare, type ContextTone } from "@/lib/usage";
import { useLiveContext } from "@/state/live-context";
import type { TaskUsage } from "@/state/store";
import { HOVER_CLOSE_GRACE_MS, HOVER_OPEN_DELAY_MS } from "@/components/organisms/chat/LinkHoverCard";
import { Popover } from "@/components/molecules/Popover";

const RING_SIZE = 18;
const RING_STROKE = 2;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

const RING_INK: Record<ContextTone, string> = { quiet: "text-ink/[0.56] hover:text-ink", warning: "text-warning", danger: "text-danger" };
const PERCENT_INK: Record<ContextTone, string> = { quiet: "text-ink", warning: "text-warning", danger: "text-danger" };
const BAR_FILL: Record<ContextTone, string> = { quiet: "bg-ink/60", warning: "bg-warning", danger: "bg-danger" };

export function ComposerContextRing({ threadId, usage, hiddenUnderDictation = false }: {
  threadId: string;
  usage: TaskUsage | undefined;
  hiddenUnderDictation?: boolean;
}) {
  const live = useLiveContext(threadId);
  const { tokens, window: size, fraction, tone } = contextShare(live ? { ...usage?.context, ...live } : usage?.context);
  const [open, setOpen] = useState(false);
  const id = useId();
  const composerBox = useRef<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const later = (value: boolean, ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(value), ms);
  };
  const now = (value: boolean) => {
    clearTimeout(timer.current);
    setOpen(value);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const count = (value: number) => new Intl.NumberFormat(activeLocale()).format(value);
  const percent = fraction === undefined ? null : new Intl.NumberFormat(activeLocale(), { style: "percent", maximumFractionDigits: 0 }).format(fraction);
  const [first, second] = tokens !== undefined && size !== undefined
    ? [t("composer.context.used", { tokens: count(tokens), window: count(size) }), t("composer.context.remaining", { tokens: count(Math.max(0, size - tokens)) })]
    : tokens !== undefined
      ? [t("composer.context.usedOnly", { tokens: count(tokens) }), t("composer.context.noLimit")]
      : size !== undefined
        ? [t("composer.context.capacity", { tokens: count(size) }), t("composer.context.waiting")]
        : [t("composer.context.unreported"), null];

  return (
    <>
      <span
        ref={(ring) => { composerBox.current = ring?.closest<HTMLElement>("[data-tour='composer']") ?? ring; }}
        role="img"
        tabIndex={0}
        data-context-ring={tone}
        aria-label={percent ? t("composer.context.name", { percent }) : t("composer.context.title")}
        aria-describedby={open ? id : undefined}
        onPointerEnter={(event) => { if (event.pointerType !== "touch") later(true, HOVER_OPEN_DELAY_MS); }}
        onPointerLeave={(event) => { if (event.pointerType !== "touch") later(false, HOVER_CLOSE_GRACE_MS); }}
        onFocus={() => now(true)}
        onBlur={() => now(false)}
        className={cn("-mx-[5px] flex size-7 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus", RING_INK[tone], hiddenUnderDictation && "invisible")}
      >
        <svg width={RING_SIZE} height={RING_SIZE} viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`} fill="none" aria-hidden="true" className="-rotate-90">
          <circle cx={RING_SIZE / 2} cy={RING_SIZE / 2} r={RING_RADIUS} stroke="currentColor" strokeWidth={RING_STROKE} opacity={0.25} />
          {fraction !== undefined && fraction > 0 && (
            <circle cx={RING_SIZE / 2} cy={RING_SIZE / 2} r={RING_RADIUS} stroke="currentColor" strokeWidth={RING_STROKE} strokeLinecap="round" className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-300 motion-safe:ease-out"
              strokeDasharray={RING_LENGTH} strokeDashoffset={RING_LENGTH * (1 - fraction)} />
          )}
        </svg>
      </span>
      <Popover
        open={open}
        onClose={() => now(false)}
        anchor={composerBox}
        id={id}
        role="tooltip"
        label={t("composer.context.title")}
        initialFocus="none"
        side="top"
        className="w-64 text-[13px] leading-5 text-ink"
      >
        <div
          className="flex flex-col p-3"
          onPointerEnter={(event) => { if (event.pointerType !== "touch") clearTimeout(timer.current); }}
          onPointerLeave={(event) => { if (event.pointerType !== "touch") later(false, HOVER_CLOSE_GRACE_MS); }}
        >
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-ink-secondary">{t("composer.context.title")}</span>
            {percent && <span className={cn("tabular-nums", PERCENT_INK[tone])}>{percent}</span>}
          </div>
          {fraction !== undefined && (
            <div aria-hidden="true" className="mt-2 h-1 overflow-hidden rounded-full bg-fill-hover">
              <div className={cn("h-full rounded-full", BAR_FILL[tone])} style={{ width: `${fraction * 100}%` }} />
            </div>
          )}
          <div className="mt-2.5 tabular-nums">{first}</div>
          {second && <div className="tabular-nums text-ink-secondary">{second}</div>}
        </div>
      </Popover>
    </>
  );
}
