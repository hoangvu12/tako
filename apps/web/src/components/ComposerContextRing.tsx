import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { contextShare, type ContextTone } from "@/lib/usage";
import { useLiveContext } from "@/state/live-context";
import type { TaskUsage } from "@/state/store";
import { HOVER_CLOSE_GRACE_MS, HOVER_OPEN_DELAY_MS, placeCard } from "./LinkHoverCard";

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
  const ringRef = useRef<HTMLSpanElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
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

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const ring = ringRef.current, card = cardRef.current;
      if (!ring || !card) return;
      const at = ring.getBoundingClientRect();
      const box = ring.closest("[data-tour='composer']")?.getBoundingClientRect() ?? at;
      const spot = placeCard({ left: at.left, right: at.right, width: at.width, top: box.top, bottom: box.bottom, height: box.height },
        { width: card.offsetWidth, height: card.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
      card.style.left = `${Math.min(spot.left, Math.max(0, box.right - card.offsetWidth))}px`;
      card.style.top = `${spot.top}px`;
      card.style.visibility = "visible";
    };
    place();
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      clearTimeout(timer.current);
      setOpen(false);
    };
    window.addEventListener("resize", place);
    document.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open]);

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
        ref={ringRef}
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
      {open && createPortal(
        <div
          ref={cardRef}
          id={id}
          role="tooltip"
          data-context-card=""
          data-state="open"
          className="link-preview popover-surface fixed z-50 flex w-64 origin-bottom flex-col rounded-[16px] border-[0.5px] border-ink/10 p-3 text-[13px] leading-5 text-ink shadow-(--shadow-popover)"
          style={{ left: 0, top: 0, visibility: "hidden" }}
          onPointerEnter={(event) => { if (event.pointerType !== "touch") clearTimeout(timer.current); }}
          onPointerLeave={(event) => { if (event.pointerType !== "touch") later(false, HOVER_CLOSE_GRACE_MS); }}
        >
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-ink-secondary">{t("composer.context.title")}</span>
            {percent && <span className={cn("tabular-nums", PERCENT_INK[tone])}>{percent}</span>}
          </div>
          {fraction !== undefined && (
            <div aria-hidden="true" className="mt-2 h-1 overflow-hidden rounded-full bg-ink/10">
              <div className={cn("h-full rounded-full", BAR_FILL[tone])} style={{ width: `${fraction * 100}%` }} />
            </div>
          )}
          <div className="mt-2.5 tabular-nums">{first}</div>
          {second && <div className="tabular-nums text-ink-secondary">{second}</div>}
        </div>,
        document.body,
      )}
    </>
  );
}
