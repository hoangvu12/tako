import type { ReactNode } from "react";
import { SIMPLE_CARD } from "./SettingsPrimitives";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { shownShare, useUsageDisplay } from "@/lib/usage-display";

type MeterBand = "ok" | "near" | "full";

const NEAR_PERCENT = 80;
const SUMMARY_BAR: Record<MeterBand, string> = { ok: "bg-ink/80", near: "bg-warning", full: "bg-danger" };

const meterBand = (percent: number): MeterBand => (percent >= 100 ? "full" : percent >= NEAR_PERCENT ? "near" : "ok");

export function UsageSummaryCard({ title, usedPercent, label, note }: {
  title: string;
  usedPercent: number;
  label: string;
  note: ReactNode;
}) {
  const display = useUsageDisplay();
  const band = meterBand(usedPercent);
  const share = shownShare(usedPercent, display);
  return (
    <section data-usage-summary="plan" data-band={band} aria-label={label} className={cn(SIMPLE_CARD, "border-0 px-3.5 max-sm:px-4 py-2.5")}>
      <p className="text-[13px] leading-[18px] text-ink">{title}</p>
      <p className="mt-1 flex items-baseline gap-1.5">
        <span className="text-[17px] font-medium leading-6 text-ink tabular-nums">{share}%</span>
        <span className="text-[13px] text-ink-secondary">{t(display === "left" ? "settings.simple.billing.left" : "settings.simple.billing.used")}</span>
      </p>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={share} className="mt-2 h-1 w-full overflow-hidden rounded-full bg-ink/[0.04]">
        <div className={cn("h-full rounded-full", SUMMARY_BAR[band])} style={{ width: `${share > 0 ? Math.max(share, 1) : 0}%` }} />
      </div>
      <p className="mt-2 text-[12px] leading-4 text-ink-secondary">{note}</p>
    </section>
  );
}
