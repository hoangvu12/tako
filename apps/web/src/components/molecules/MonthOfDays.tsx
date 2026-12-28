import { Calendar, CalendarDay, CalendarGrid, CalendarHeading, CalendarNext, CalendarPrevious, CalendarWeekday, CalendarWeekdays, CalendarWeeks } from "@ui-sdk/react/calendar";
import { ChevronLeft, ChevronRight } from "@/icons";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { Dropdown } from "./Dropdown";

const YEARS_BACK = 100;
const YEARS_AHEAD = 20;
const TURN = "flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-secondary hover:bg-fill hover:text-ink not-forced-colors:outline-none off:cursor-default off:bg-transparent off:text-ink-off touch:size-11";
const DAY = "group/day h-8 cursor-pointer p-0 not-forced-colors:outline-none data-disabled:cursor-default drawer:h-11";

export const dayToday = (): string => {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
};

const monthOf = (date: string) => date.slice(0, 7);
const twoDigits = (number: number) => String(number).padStart(2, "0");
const said = (date: string, format: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(activeLocale(), { ...format, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

export function monthWithin(month: string, min?: string, max?: string): string {
  if (min && month < monthOf(min)) return monthOf(min);
  return max && month > monthOf(max) ? monthOf(max) : month;
}

const yearStandsFirst = () => new Intl.DateTimeFormat(activeLocale(), { month: "long", year: "numeric" }).formatToParts().find(({ type }) => type === "month" || type === "year")?.type === "year";

function MonthAndYear({ month, min, max, onMonth }: { month: string; min?: string; max?: string; onMonth: (month: string) => void }) {
  const [year, monthOfYear] = month.split("-") as [string, string];
  const thisYear = new Date().getFullYear();
  const first = Math.min(Number(year), min ? Number(min.slice(0, 4)) : thisYear - YEARS_BACK), last = Math.max(Number(year), max ? Number(max.slice(0, 4)) : thisYear + YEARS_AHEAD);
  const years = Array.from({ length: last - first + 1 }, (_, index) => String(first + index).padStart(4, "0"));
  const months = Array.from({ length: 12 }, (_, index) => twoDigits(index + 1));
  return (
    <div className={cn("flex min-w-0 flex-1 items-center gap-3 ps-2 drawer:ps-3", yearStandsFirst() && "flex-row-reverse justify-end")}>
      <Dropdown look="heading" label={t("date.month")} value={monthOfYear} onValueChange={(next) => onMonth(`${year}-${next}`)}
        options={months.map((one) => ({ value: one, label: said(`${year}-${one}-01`, { month: "long" }), disabled: monthWithin(`${year}-${one}`, min, max) !== `${year}-${one}` }))} />
      <Dropdown look="heading" label={t("date.year")} value={year} onValueChange={(next) => onMonth(monthWithin(`${next}-${monthOfYear}`, min, max))}
        options={years.map((one) => ({ value: one, label: said(`${one}-01-01`, { year: "numeric" }) }))} />
    </div>
  );
}

export function MonthOfDays({ value, month, min, max, onMonth, onPick }: { value: string; month: string; min?: string; max?: string; onMonth: (month: string) => void; onPick: (date: string) => void }) {
  return (
    <Calendar value={value || null} month={month} min={min} max={max} today={dayToday()} locale={activeLocale()} fixedWeeks deselectable
      onMonthChange={onMonth} onValueChange={(next) => onPick(typeof next === "string" ? next : value)}>
      <CalendarHeading className="sr-only" />
      <div className="flex items-center">
        <MonthAndYear month={month} min={min} max={max} onMonth={onMonth} />
        <CalendarPrevious aria-label={t("date.previousMonth")} className={TURN}><ChevronLeft size={16} aria-hidden="true" className="rtl:-scale-x-100" /></CalendarPrevious>
        <CalendarNext aria-label={t("date.nextMonth")} className={TURN}><ChevronRight size={16} aria-hidden="true" className="rtl:-scale-x-100" /></CalendarNext>
      </div>
      <CalendarGrid className="w-full table-fixed border-collapse">
        <CalendarWeekdays>{(index) => <CalendarWeekday index={index} className="h-7 text-center text-small font-normal text-ink-tertiary drawer:h-9 drawer:text-body" />}</CalendarWeekdays>
        <CalendarWeeks>
          {(cell) => (
            <CalendarDay value={cell.date} className={DAY}>
              {({ label, selected, today, outside, disabled }) => (
                <span className={cn("mx-auto flex size-8 items-center justify-center rounded-full text-label tabular-nums group-focus-visible/day:outline-2 group-focus-visible/day:outline-focus drawer:size-11 drawer:text-base",
                  selected && !outside ? "bg-primary text-primary-ink" : cn(disabled ? "text-ink-off" : cn("group-hover/day:bg-fill", outside ? "text-ink-tertiary" : "text-ink"), today && !outside && "font-semibold text-accent-text"))}>
                  {label}
                </span>
              )}
            </CalendarDay>
          )}
        </CalendarWeeks>
      </CalendarGrid>
    </Calendar>
  );
}
