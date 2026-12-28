import { useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { upperFirst } from "@/lib/lower-first";
import { reportsUsage, rowShare, usageRows, windowLabel, type EngineLimit } from "@/lib/limit-resets";
import { shownShare, useUsageDisplay } from "@/lib/usage-display";
import { useEngineLimits } from "@/state/server-data/usage-limits";
import { NEAR_LIMIT_PERCENT } from "../../../../../../packages/shared/limit-reset";
import { Icon } from "@/components/atoms/icons/Icon";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function relative(at: number, now: number): string {
  const left = Math.max(0, at - now);
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  const when = left >= DAY ? format.format(Math.round(left / DAY), "day")
    : left >= HOUR ? format.format(Math.round(left / HOUR), "hour")
      : format.format(Math.max(1, Math.round(left / MINUTE)), "minute");
  return when;
}

/** "Resets in 4 days", or with its window "Weekly limit resets in 4 days": Grok's relative reset line. */
export function resetsIn(at: number, now = Date.now(), window?: Parameters<typeof windowLabel>[0]): string {
  const when = relative(at, now);
  return window ? upperFirst(t("nativeUsage.windowResets", { window: windowLabel(window), when })) : t("nativeUsage.resets", { when });
}

function windowLine(window: Parameters<typeof windowLabel>[0], resetsAt: number | null, now: number): string {
  return resetsAt !== null && resetsAt > now ? resetsIn(resetsAt, now, window) : windowName(window);
}

export function UsageBar({ share, warn, className }: { share: number; warn?: boolean; className?: string }) {
  return (
    <div aria-hidden="true" data-usage-meter="" className={cn("h-1 overflow-hidden rounded-full bg-ink/[0.06]", className)}>
      <div className={cn("h-full rounded-full", warn ? "bg-danger" : "bg-accent-border")} style={{ width: `${Math.min(100, Math.max(0, share))}%` }} />
    </div>
  );
}

function windowName(window: Parameters<typeof windowLabel>[0]) {
  return upperFirst(t("nativeUsage.windowLimit", { window: windowLabel(window) }));
}

export function UsageMeterRow({ engine }: { engine: string | undefined }) {
  const limit = useEngineLimits().find((candidate) => candidate.engine === engine);
  const display = useUsageDisplay();
  if (!reportsUsage(limit)) return null;
  const rows = usageRows(limit);
  const lead = rows.find((row) => row.window === limit.window) ?? rows[0];
  if (!lead) return null;
  const hint = windowLine(lead.window, lead.resetsAt, Date.now());
  return (
    <div data-panel-row="usage" className="flex flex-col gap-1.5 rounded-lg px-2 py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <div className="min-w-0 flex-1">
          <div data-usage-title="" className="text-[13px] leading-[18px] tracking-[0.015em] text-ink">{t("nativeUsage.rowTitle")}</div>
          <div className="truncate text-[13px] leading-[18px] tracking-[0.015em] text-ink-secondary">{hint}</div>
        </div>
        <span className={cn("shrink-0 text-[13px] leading-[18px] tabular-nums", lead.tone === "out" ? "text-danger" : "text-ink-secondary")}>
          {lead.tone === "out" ? t("nativeUsage.atLimit") : t(display === "left" ? "nativeUsage.percentLeft" : "nativeUsage.percentUsed", { percent: rowShare(lead, display) })}
        </span>
      </div>
      <UsageBar share={rowShare(lead, display)} warn={lead.tone === "out"} />
    </div>
  );
}

const dismissed = new Set<string>();
const dismissKey = (limit: EngineLimit) => `${limit.engine}:${limit.resetsAt ?? ""}`;

export function UsageBanner({ engine, onSeeUsage }: { engine: string | undefined; onSeeUsage: () => void }) {
  const limit = useEngineLimits().find((candidate) => candidate.engine === engine);
  const display = useUsageDisplay();
  const [, setHidden] = useState(0);
  if (!reportsUsage(limit) || dismissed.has(dismissKey(limit))) return null;
  const used = Math.round(limit.usedPercent ?? 0);
  if (!limit.blocked && used < NEAR_LIMIT_PERCENT) return null;
  const now = Date.now();
  const out = limit.blocked || used >= 100;
  const reset = limit.resetsAt !== null && limit.resetsAt > now ? resetsIn(limit.resetsAt, now) : null;
  return (
    <div role="status" data-usage-banner={out ? "danger" : "warning"}
      className={cn("flex items-center gap-2.5 rounded-[14px] py-2 pe-2 ps-3 backdrop-blur-md", out ? "bg-[color-mix(in_srgb,color-mix(in_srgb,var(--color-danger)_7%,var(--color-app))_85%,transparent)]" : "bg-[color-mix(in_srgb,color-mix(in_srgb,var(--color-ink)_4%,var(--color-app))_85%,transparent)]")}>
      <Icon name="gauge" size={16} className={out ? "text-danger" : "text-ink-secondary"} />
      <div className="min-w-0 flex-1">
        <div className="text-[13px] leading-[18px] tracking-[-0.08px] text-ink">
          {out ? t("nativeUsage.banner.out", { engine: limit.name })
            : t(display === "left" ? "nativeUsage.banner.nearLeft" : "nativeUsage.banner.near", { engine: limit.name, percent: shownShare(used, display) })}
        </div>
        {reset && <div className="text-[13px] leading-[18px] tracking-[-0.08px] text-ink-secondary">{reset}</div>}
      </div>
      <button type="button" data-usage-see="" onClick={onSeeUsage}
        className="h-7 shrink-0 cursor-pointer rounded-full bg-ink/[0.07] px-3 text-[12px] font-medium leading-4 text-ink transition-colors duration-[120ms] ease-out hover:bg-ink/[0.11] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus">
        {t("nativeUsage.banner.see")}
      </button>
      <button type="button" aria-label={t("nativeUsage.banner.dismiss")} title={t("nativeUsage.banner.dismiss")}
        onClick={() => { dismissed.add(dismissKey(limit)); setHidden((count) => count + 1); }}
        className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink/[0.56] transition-colors duration-[120ms] ease-out hover:bg-ink/[0.06] hover:text-ink-secondary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus">
        <Icon name="close" size={12} />
      </button>
    </div>
  );
}
