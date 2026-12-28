import { atLocalTime } from "@/lib/routine-calendar";
import type { RoutineSchedule } from "@/lib/routines";
import { cronCadence, cronScheduleLabel, type CronCadence } from "../../../../packages/shared/cron-label";
import { activeLocale, t } from "@/lib/i18n";
import { limitResetWhen } from "@/lib/limit-resets";
import { formatTime, onOneLine } from "@/lib/format-time";

export const dayName = (day: number, style: "long" | "short") => new Date(2026, 0, 4 + day).toLocaleDateString(activeLocale(), { weekday: style });

export function niceDate(at: number): string {
  return new Date(at).toLocaleDateString(activeLocale(), { weekday: "long", month: "long", day: "numeric" });
}

export function intervalLabel(minutes: number): string {
  if (minutes < 60) return t("automations.when.everyMinutes", { count: minutes });
  if (minutes === 60) return t("automations.when.everyHour");
  if (minutes % 60 === 0) return t("automations.when.everyHours", { count: minutes / 60 });
  return t("automations.when.everyHoursMinutes", { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}

export const isWorkWeek = (days: number[]) => days.join(",") === "1,2,3,4,5";

export const shortDays = (days: number[]) => days.map((day) => dayName(day, "short")).join(", ");

export const untilDate = (at: number) =>
  t("automations.when.until", { date: new Date(at).toLocaleDateString(activeLocale(), { month: "short", day: "numeric", year: "numeric" }) });

function intervalRestrictions(schedule: Extract<RoutineSchedule, { type: "interval" }>): string[] {
  const details: string[] = [];
  if (schedule.weekdays && schedule.weekdays.length < 7) {
    details.push(isWorkWeek(schedule.weekdays) ? t("routines.repeat.weekdays") : shortDays(schedule.weekdays));
  }
  if (schedule.window) {
    const wallTime = (time: string) => {
      const [hour, minute] = time.split(":").map(Number);
      return onOneLine(formatTime(new Date(2000, 0, 1, hour, minute).getTime()));
    };
    details.push(`${wallTime(schedule.window.start)}–${wallTime(schedule.window.end)}`);
  }
  if (schedule.endsAt != null) {
    details.push(untilDate(schedule.endsAt));
  }
  return details;
}

export function cadenceWhen({ everyMinutes, atMinute, weekdays }: CronCadence): string {
  const when = everyMinutes === 1 ? t("automations.when.everyMinute")
    : everyMinutes < 60 ? t("automations.when.everyMinutes", { count: everyMinutes })
      : everyMinutes > 60 ? t("automations.when.everyHours", { count: everyMinutes / 60 })
        : atMinute ? t("automations.when.everyHourAt", { minute: String(atMinute).padStart(2, "0") })
          : t("automations.when.everyHour");
  return weekdays ? t("automations.when.onWeekdays", { when }) : when;
}

function cronLabel(schedule: Extract<RoutineSchedule, { type: "cron" }>): string {
  const cadence = cronCadence(schedule.expression);
  return cadence ? cadenceWhen(cadence) : cronScheduleLabel(schedule);
}

export function scheduleLabel(schedule: RoutineSchedule | { type: "once"; at: number } | { type: "daily"; time: string; weekdays: number[] }): string {
  if (schedule.type === "cron") return cronLabel(schedule);
  if (schedule.type === "limit_reset") return limitResetWhen(schedule);
  if (schedule.type === "once") return `${niceDate(schedule.at)}, ${onOneLine(formatTime(schedule.at))}`;
  if (schedule.type === "interval") {
    return [intervalLabel(schedule.everyMinutes), ...intervalRestrictions(schedule)].join(" · ");
  }
  return dailyWhen(onOneLine(formatTime(atLocalTime(Date.now(), schedule.time))), schedule.weekdays);
}

export function dailyWhen(time: string, days: number[]): string {
  if (days.length === 7) return t("automations.when.everyDay", { time });
  if (isWorkWeek(days)) return t("automations.when.everyWeekday", { time });
  const names = days.map((day) => dayName(day, days.length === 1 ? "long" : "short"));
  return t("automations.when.everyDays", { days: new Intl.ListFormat(activeLocale(), { type: "conjunction" }).format(names), time });
}
