import type { PlanSpend } from "../../../../packages/shared/limit-reset";
import { activeLocale, t } from "./i18n";

function money(minor: number, { currency, exponent }: PlanSpend): string {
  const amount = minor / 10 ** exponent;
  try {
    return new Intl.NumberFormat(activeLocale(), { style: "currency", currency, minimumFractionDigits: exponent, maximumFractionDigits: exponent }).format(amount);
  } catch {
    return `${amount.toFixed(Math.min(exponent, 100))} ${currency}`;
  }
}

/** "$46.31 of $500.00 extra", or "… spent" for a plan that is itself a budget. */
export function formatPlanSpend(spend: PlanSpend & { extra: boolean }): string {
  return t(spend.extra ? "planUsage.extraAmounts" : "planUsage.spendAmounts", { used: money(spend.usedMinor, spend), limit: money(spend.limitMinor, spend) });
}
