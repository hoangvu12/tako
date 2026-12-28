import { useMemo } from "react";
import { Clock } from "@/icons";
import { formatTime } from "@/lib/format-time";
import { t } from "@/lib/i18n";
import { Dropdown, type DropdownProps } from "./Dropdown";

const DAY = 24 * 60;

function minutesOf(time: string | undefined): number | undefined {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time?.trim() ?? "");
  if (!match) return undefined;
  const [hours, minutes] = [Number(match[1]), Number(match[2])];
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : undefined;
}

const timeOf = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

function clockTime(value: string): string {
  const minutes = minutesOf(value);
  return minutes === undefined ? "" : timeOf(minutes);
}

function timeSlots({ min, max, step = 15, held }: { min?: string; max?: string; step?: number; held?: string }): string[] {
  const from = minutesOf(min) ?? 0;
  const to = minutesOf(max) ?? DAY - 1;
  const slots = new Set<number>();
  for (let at = from; at <= to; at += step) slots.add(at);
  const value = minutesOf(held);
  if (value !== undefined && value >= from && value <= to) slots.add(value);
  return [...slots].sort((one, other) => one - other).map(timeOf);
}

const shownTime = (time: string): string => {
  const minutes = minutesOf(time) ?? 0;
  return formatTime(new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60).getTime());
};

function nextFromNow(slots: readonly string[]): string | undefined {
  const now = timeOf(new Date().getHours() * 60 + new Date().getMinutes());
  return slots.find((slot) => slot >= now) ?? slots.at(-1);
}

export function TimePicker({ value, min, max, step, placeholder = t("widget.time.choose"), ...field }: Omit<DropdownProps<string>, "options" | "look" | "start" | "opensAt" | "className" | "listClassName"> & {
  min?: string;
  max?: string;
  step?: number;
}) {
  const held = clockTime(value);
  const slots = useMemo(() => timeSlots({ min, max, step, held }), [min, max, step, held]);
  return (
    <Dropdown
      {...field}
      look="card"
      listClassName="touch:max-h-[min(270px,var(--available-height))]"
      start={<Clock aria-hidden="true" size={14} />}
      value={held}
      placeholder={placeholder}
      options={slots.map((slot) => ({ value: slot, label: shownTime(slot) }))}
      opensAt={() => nextFromNow(slots)}
    />
  );
}
