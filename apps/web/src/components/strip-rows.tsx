import { useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { CheckCircle2, CircleAlert, Clock3, Loader2, Square, type GlyphIcon } from "../icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { BENCHO, DURATION, EASE_OUT, SPRING_SETTLE } from "@/lib/motion-presets";
import { pacedOut, pacedSeconds, pacedSpring } from "@/lib/motion-speed";
import type { StartedState } from "@/lib/started-work";
import { MotionDiv, useMotionReduced } from "./ui/SheetMotion";

export const ICON = 14;
export const ICON_SLOT = "flex size-4 shrink-0 items-center justify-center";
export const STRIP_NAMES_AT = 32;
export const LINE = "flex min-h-8 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-focus touch:min-h-11";
export const ROW = "relative flex min-w-0 items-center rounded-lg pr-1";
export const TRAILING_SLOT = "flex size-7 shrink-0 items-center justify-center";
export const QUIET_BUTTON = "rounded-lg text-ink-secondary outline-none hover:bg-ink/[0.06] hover:text-ink focus-visible:ring-2 focus-visible:ring-focus";
export const TIME = "shrink-0 px-1 text-[12px] tabular-nums";

export const WORK_STATE: Record<StartedState, { Icon: GlyphIcon; iconClass: string; label: () => string }> = {
  working: { Icon: Loader2, iconClass: "animate-spin text-success", label: () => t("ambient.status.working") },
  waiting: { Icon: Clock3, iconClass: "text-ink-secondary", label: () => t("ambient.status.waiting") },
  "needs-you": { Icon: CircleAlert, iconClass: "text-warning", label: () => t("ambient.status.needsYou") },
  done: { Icon: CheckCircle2, iconClass: "text-ink-tertiary", label: () => t("common.done") },
  failed: { Icon: CircleAlert, iconClass: "text-ink-tertiary", label: () => t("ambient.status.error") },
};

export function useSize<T extends HTMLElement>(side: "offsetWidth" | "offsetHeight") {
  const [node, ref] = useState<T | null>(null);
  const [size, setSize] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!node) return;
    setSize(node[side]);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setSize(node[side]));
    observer.observe(node);
    return () => observer.disconnect();
  }, [node, side]);
  return [ref, size] as const;
}

export function useSecondsClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function useStripMotion() {
  const reduced = useMotionReduced();
  return useMemo(() => {
    const ease = pacedOut(EASE_OUT);
    const fade = { duration: pacedSeconds(BENCHO.dur.fast), ease };
    const leave = { duration: pacedSeconds(DURATION.fast), ease };
    return {
      travel: (distance: number) => reduced ? 0 : distance,
      fold: reduced ? { duration: 0, opacity: fade } : { duration: pacedSeconds(BENCHO.dur.base), ease, opacity: fade },
      row: reduced ? fade : { duration: pacedSeconds(BENCHO.dur.base), ease },
      glide: reduced ? null : pacedSpring(SPRING_SETTLE),
      leave,
    };
  }, [reduced]);
}

export function StripRows({ children }: { children: ReactNode }) {
  const played = useStripMotion();
  const [listRef, listHeight] = useSize<HTMLDivElement>("offsetHeight");
  return (
    <MotionDiv initial={false} animate={{ height: listHeight ?? "auto" }} transition={played.fold} className="scroll-fade-list max-h-[min(20rem,40dvh)] overflow-y-auto overscroll-contain">
      <div ref={listRef} className="relative flex flex-col">{children}</div>
    </MotionDiv>
  );
}

export function StopButton({ label, disabled, onStop }: { label: string; disabled?: boolean; onStop(): void }) {
  return (
    <button type="button" aria-label={label} title={t("chat.stop")} disabled={disabled} onClick={onStop} className={cn(TRAILING_SLOT, QUIET_BUTTON, "disabled:opacity-40")}>
      <Square size={12} fill="currentColor" aria-hidden="true" />
    </button>
  );
}
