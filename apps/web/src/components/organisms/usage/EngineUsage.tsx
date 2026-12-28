import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject, type SyntheticEvent } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import {
  limitLine, reportsUsage, resetTime, rowShare, usageBars, usageRows, usageTone, USAGE_BARS, windowLabel,
  type EngineLimit, type UsageTone,
} from "@/lib/limit-resets";
import { useUsageDisplay } from "@/lib/usage-display";
import { useEngineLimits, useLimitCheck } from "@/state/server-data/usage-limits";
import { useOtherDevice } from "@/lib/other-device";
import type { Routine } from "@/lib/routines";
import { api, useStore } from "@/state/store";
import { TextButton } from "@/components/atoms/TextButton";
import { IconButton } from "@/components/atoms/IconButton";
import { Popover } from "@/components/molecules/Popover";
import { useRelativeNow } from "@/components/organisms/sidebar/SidebarThreadRow";
import { openBotSettings } from "@/components/organisms/bot-panel/panel-link";
import { friendlyError } from "@/lib/plain-error";

export function useLimitResetContinue(botId: string | undefined, threadId: string | undefined, resetsAt: number | undefined) {
  const { dispatch } = useStore();
  const [state, setState] = useState<"idle" | "working">("idle");
  const [continuedReset, setContinuedReset] = useState<number>();
  const offline = useOtherDevice()?.offline;
  if (offline || !botId || !threadId || !resetsAt || resetsAt <= Date.now() || continuedReset === resetsAt) return undefined;
  return {
    label: t("chat.limit.continueAt", { time: resetTime(resetsAt) }),
    onClick: () => {
      if (state === "working") return;
      setState("working");
      void api<{ routine?: Routine }>("/api/limit-resets/continue", { method: "POST", body: JSON.stringify({ botId, threadId }) })
        .then((response) => {
          if (response.routine) dispatch({ type: "routinePatched", routine: response.routine });
          setState("idle");
          setContinuedReset(resetsAt);
        })
        .catch((cause) => {
          setState("idle");
          dispatch({ type: "error", message: friendlyError(cause) });
        });
    },
  };
}

function useEngineUsage(engine: string | undefined): EngineLimit | undefined {
  const limit = useEngineLimits().find((candidate) => candidate.engine === engine);
  return reportsUsage(limit) ? limit : undefined;
}

const BAR_STEP = 4;
const BAR_WIDTH = 2;
const GLYPH_HEIGHT = 14;
const BASELINE_INSET = 2;
const TALLEST = GLYPH_HEIGHT - BASELINE_INSET;
const GLYPH_WIDTH = BAR_STEP * USAGE_BARS - (BAR_STEP - BAR_WIDTH);
const TONE_INK: Record<UsageTone, string> = { fine: "text-ink-tertiary", near: "text-warning", out: "text-warning" };

export function UsageGlyph({ limit, className }: { limit: EngineLimit; className?: string }) {
  const filled = usageBars(limit);
  const tone = usageTone(limit);
  const step = Math.round(TALLEST / 2 / (USAGE_BARS - 1));
  return (
    <svg aria-hidden="true" data-usage-glyph={filled} width={GLYPH_WIDTH} height={GLYPH_HEIGHT} viewBox={`0 0 ${GLYPH_WIDTH} ${GLYPH_HEIGHT}`}
      className={cn("shrink-0", TONE_INK[tone], className)}>
      {Array.from({ length: USAGE_BARS }, (_, index) => {
        const height = TALLEST - (USAGE_BARS - 1 - index) * step;
        return <rect key={index} x={index * BAR_STEP} y={TALLEST - height} width={BAR_WIDTH} height={height} fill="currentColor" opacity={index < filled ? 1 : 0.3} />;
      })}
      {tone === "out" && <path d={`M0.75 ${TALLEST - 0.75}L${GLYPH_WIDTH - 0.75} 0.75`} stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />}
    </svg>
  );
}

export function UsageRows({ limit }: { limit: EngineLimit }) {
  const [checking, setChecking] = useState(false);
  const checkNow = useLimitCheck();
  const display = useUsageDisplay();
  const now = useRelativeNow();
  return (
    <div data-usage-rows className="flex flex-col gap-2">
      <div className="text-label font-medium text-ink">{limit.name}</div>
      {usageRows(limit).map((row) => (
        <div key={row.window} data-usage-row={row.window} className="flex flex-col gap-1">
          <div className="flex items-baseline gap-2 text-small">
            <span className="text-ink-secondary">{windowLabel(row.window)}</span>
            <span className={cn("font-medium tabular-nums", row.tone === "fine" ? "text-ink" : "text-warning")}>
              {row.tone === "out" ? t("limits.windowAtLimit") : display === "left" ? t("planUsage.left", { remaining: row.left }) : t("planUsage.used", { used: 100 - row.left })}
            </span>
            {row.resetsAt !== null && row.resetsAt > now && (
              <span className="ms-auto shrink-0 tabular-nums text-ink-tertiary">{t("limits.resets", { time: resetTime(row.resetsAt, now) })}</span>
            )}
          </div>
          <div aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-ink/[0.08]">
            <div className={cn("h-full rounded-full", row.tone === "fine" ? "bg-ink-tertiary" : "bg-warning")} style={{ width: `${rowShare(row, display)}%` }} />
          </div>
        </div>
      ))}
      {limit.blocked && (
        <p className="text-small text-ink-tertiary">
          {t("limits.clearsOnReply", { engine: limit.name })}{" "}
          <TextButton look="accent" size="small" data-usage-check="" className="-ms-1.5" busy={checking} onClick={() => { setChecking(true); void checkNow().finally(() => setChecking(false)); }}>
            {t("common.checkAgain")}
          </TextButton>
        </p>
      )}
    </div>
  );
}

const HOVER_OPEN_MS = 250;
const HOVER_CLOSE_MS = 150;
const NO_TIP_OVER_THE_CARD = "";
const keepFromTheButtonAround = (event: SyntheticEvent) => event.stopPropagation();

function UsageCard({ limit, open, anchor, onEnter, onLeave, onClose }: { limit: EngineLimit; open: boolean; anchor: RefObject<HTMLElement | null>; onEnter: () => void; onLeave: () => void; onClose: () => void }) {
  return (
    <Popover open={open} onClose={onClose} anchor={anchor} label={limit.name} role="group" side="top" align="center" initialFocus="none" data-usage-card="" className="w-[272px]">
      <div className="px-3 py-2.5" onPointerEnter={onEnter} onPointerLeave={onLeave} onPointerDown={keepFromTheButtonAround} onMouseDown={keepFromTheButtonAround} onClick={keepFromTheButtonAround} onKeyDown={keepFromTheButtonAround}>
        <UsageRows limit={limit} />
      </div>
    </Popover>
  );
}

export function UsageBars({ engine, hover = true, className }: { engine: string | undefined; hover?: boolean; className?: string }) {
  const limit = useEngineUsage(engine);
  const display = useUsageDisplay();
  const now = useRelativeNow();
  const [open, setOpen] = useState(false);
  const spot = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!limit) return null;
  const tone = usageTone(limit);
  const later = (next: () => void, ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(next, ms);
  };
  const enter = (event?: ReactPointerEvent) => {
    if (!hover || event?.pointerType === "touch" || spot.current?.closest("[aria-expanded=true]")) return;
    later(() => setOpen(true), open ? 0 : HOVER_OPEN_MS);
  };
  const leave = () => later(() => setOpen(false), HOVER_CLOSE_MS);
  return (
    <span ref={spot} title={NO_TIP_OVER_THE_CARD} data-usage-bars={tone} data-usage-warn={tone === "fine" ? undefined : ""} className={cn("flex shrink-0 items-center", className)}
      onPointerEnter={enter} onPointerLeave={leave} onPointerDown={() => later(() => setOpen(false), 0)}>
      <UsageGlyph limit={limit} />
      <span className="sr-only">{limitLine(limit, now, ", ", display)}</span>
      {hover && <UsageCard limit={limit} open={open} anchor={spot} onEnter={() => enter()} onLeave={leave} onClose={() => setOpen(false)} />}
    </span>
  );
}

export function UsageAlert({ engine }: { engine: string | undefined }) {
  const { dispatch } = useStore();
  const limit = useEngineUsage(engine);
  const display = useUsageDisplay();
  const now = useRelativeNow();
  if (!limit || usageTone(limit) === "fine") return null;
  const line = limitLine(limit, now, ", ", display);
  return (
    <IconButton look="floating" size="card" data-usage-alert="" label={line} onClick={() => openBotSettings(dispatch, "model")}>
      <UsageGlyph limit={limit} />
    </IconButton>
  );
}
