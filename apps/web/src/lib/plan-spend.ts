import type { EngineLimit, PlanSpend } from "../../../../packages/shared/limit-reset";
import { activeLocale, t } from "./i18n";

function money(minor: number, { currency, exponent }: PlanSpend): string {
  const amount = minor / 10 ** exponent;
  try {
    return new Intl.NumberFormat(activeLocale(), { style: "currency", currency, minimumFractionDigits: exponent, maximumFractionDigits: exponent }).format(amount);
  } catch {
    return `${amount.toFixed(Math.min(exponent, 100))} ${currency}`;
  }
}

export function formatPlanSpend(spend: NonNullable<EngineLimit["spend"]>): string {
  return t(spend.kind === "onTop" ? "planUsage.extraAmounts" : "planUsage.spendAmounts", { used: money(spend.usedMinor, spend), limit: money(spend.limitMinor, spend) });
}
