import type { Weekday } from "@/components/molecules/WeekdayPicker";
import { activeLocale, t } from "@/lib/i18n";
import { WIDGET_WEEKDAYS } from "../../../../../../packages/shared/widget";

const fromMonday = (days: number) => new Date(2024, 0, 1 + days);

let named: { locale: string; short: string[]; days: Weekday[] } | undefined;

function inThisLanguage() {
  const locale = activeLocale();
  if (named?.locale === locale) return named;
  const names = (weekday: "narrow" | "short" | "long") =>
    WIDGET_WEEKDAYS.map((_, index) => new Intl.DateTimeFormat(locale, { weekday }).format(fromMonday(index)));
  const [narrow, long] = [names("narrow"), names("long")];
  named = { locale, short: names("short"), days: WIDGET_WEEKDAYS.map((value, index) => ({ value, letter: narrow[index]!, name: long[index]! })) };
  return named;
}

export const widgetWeekdays = (): readonly Weekday[] => inThisLanguage().days;

export function widgetDaysCaption(value: string): string {
  const picked = WIDGET_WEEKDAYS.filter((day) => value.split(",").includes(day));
  const key = picked.join(",");
  if (picked.length === 7) return t("widget.days.everyDay");
  if (key === "mon,tue,wed,thu,fri") return t("widget.days.weekdays");
  if (key === "sat,sun") return t("widget.days.weekends");
  if (!picked.length) return t("widget.days.none");
  return picked.map((day) => inThisLanguage().short[WIDGET_WEEKDAYS.indexOf(day)]!.toLowerCase()).join(", ");
}
