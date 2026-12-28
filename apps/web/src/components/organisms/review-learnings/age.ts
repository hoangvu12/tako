import { t } from "@/lib/i18n";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function ageOf(at: number, now = Date.now()): string {
  const passed = now - at;
  if (passed < MINUTE) return t("reviewLearnings.age.now");
  if (passed < HOUR) return t("reviewLearnings.age.minutes", { count: Math.floor(passed / MINUTE) });
  if (passed < DAY) return t("reviewLearnings.age.hours", { count: Math.floor(passed / HOUR) });
  return t("reviewLearnings.age.days", { count: Math.floor(passed / DAY) });
}
