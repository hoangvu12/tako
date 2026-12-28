import { useState } from "react";

import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { upperFirst } from "@/lib/lower-first";
import { reportsUsage, rowShare, usageRows, windowLabel, type EngineLimit } from "@/lib/limit-resets";
import { shownShare, useUsageDisplay } from "@/lib/usage-display";
import { useEngineLimits } from "@/state/server-data/usage-limits";
import { NEAR_LIMIT_PERCENT } from "../../../../../../packages/shared/limit-reset";
import { Notice } from "@/components/molecules/Notice";
import { useRelativeNow } from "@/components/organisms/sidebar/SidebarThreadRow";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function relative(at: number, now: number): string {
  const left = Math.max(0, at - now);
  const format = new Intl.RelativeTimeFormat(activeLocale(), { numeric: "auto" });
  const when = left >= DAY ? format.format(Math.round(left / DAY), "day")
    : left >= HOUR ? format.format(Math.round(left / HOUR), "hour")
      : format.format(Math.max(1, Math.round(left / MINUTE)), "minute");
  return when;
}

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
  const now = useRelativeNow();
  if (!reportsUsage(limit)) return null;
  const rows = usageRows(limit);
  const lead = rows.find((row) => row.window === limit.window) ?? rows[0];
  if (!lead) return null;
  const hint = windowLine(lead.window, lead.resetsAt, now);
  return (
    <div data-panel-row="usage" className="flex flex-col gap-1.5 rounded-lg px-2 py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <div className="min-w-0 flex-1">
          <div data-usage-title="" className="text-label tracking-[0.015em] text-ink">{t("nativeUsage.rowTitle")}</div>
          <div className="truncate text-label tracking-[0.015em] text-ink-secondary">{hint}</div>
        </div>
        <span className={cn("shrink-0 text-label tabular-nums", lead.tone === "out" ? "text-danger" : "text-ink-secondary")}>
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
  const now = useRelativeNow();
  if (!reportsUsage(limit) || dismissed.has(dismissKey(limit))) return null;
  const used = Math.round(limit.usedPercent ?? 0);
  if (!limit.blocked && used < NEAR_LIMIT_PERCENT) return null;
  const out = limit.blocked || used >= 100;
  const reset = limit.resetsAt !== null && limit.resetsAt > now ? resetsIn(limit.resetsAt, now) : null;
  return (
    <div data-usage-banner={out ? "danger" : "warning"} className="mb-2">
      <Notice tone={out ? "reached" : "info"} icon="gauge" dismissLabel={t("nativeUsage.banner.dismiss")} onDismiss={() => { dismissed.add(dismissKey(limit)); setHidden((count) => count + 1); }}
        actions={[{ label: t("nativeUsage.banner.see"), onClick: onSeeUsage }]}>
        <span className="text-ink">
          {out ? t("nativeUsage.banner.out", { engine: limit.name })
            : t(display === "left" ? "nativeUsage.banner.nearLeft" : "nativeUsage.banner.near", { engine: limit.name, percent: shownShare(used, display) })}
        </span>{reset && <span className="text-ink-secondary">{` ${reset}`}</span>}
      </Notice>
    </div>
  );
}
