import { useState } from "react";
import { ClearField } from "@/components/molecules/ClearField";
import { fieldBox, fieldSize, type FieldLook } from "@/components/atoms/field-look";
import { Pressable } from "@/components/atoms/Pressable";
import { Calendar } from "@/icons";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { dayToday, MonthOfDays, monthWithin } from "./MonthOfDays";
import { PickerFrame, usePicker } from "./PickerFrame";

const inWords = (date: string) => new Intl.DateTimeFormat(activeLocale(), { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

export function DateField({ label, value, onValueChange, onClear, placeholder = t("date.choose"), min, max, size = "card", wrong, className, disabled, id, "aria-describedby": describedBy, ...hooks }: Pick<FieldLook, "wrong"> & {
  label: string;
  value: string;
  onValueChange: (date: string) => void;
  onClear?: () => void;
  placeholder?: string;
  min?: string;
  max?: string;
  size?: "card" | "row";
  className?: string;
  disabled?: boolean;
  id?: string;
  "aria-describedby"?: string;
  [hook: `data-${string}`]: string | undefined;
}) {
  const [month, setMonth] = useState("");
  const { button, frame, close } = usePicker({ onOpen: () => setMonth(monthWithin((value || dayToday()).slice(0, 7), min, max)) });
  const shown = value ? inWords(value) : placeholder;
  const canClear = onClear && value && !disabled;
  return (
    <span className={cn("relative flex items-center has-disabled:opacity-[var(--answer-strength,50%)]", fieldBox({ wrong }), fieldSize(size), "px-0", canClear && "pe-10", className)}>
      <Pressable {...hooks} {...button} id={id} disabled={disabled} aria-label={`${label}: ${shown}`} aria-describedby={describedBy}
        className={cn("flex h-full min-w-0 flex-1 items-center gap-2 rounded-field text-start tabular-nums", size === "card" ? "px-3" : "relative px-2.5 touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-1 touch:before:content-['']", value ? "text-ink" : "text-ink-tertiary", canClear && "pe-0")}>
        <Calendar aria-hidden="true" size={14} className="shrink-0 text-ink-secondary" />
        <span className={cn("min-w-0 truncate phone-typing:text-base", size === "card" ? "text-body" : "text-label")}>{shown}</span>
      </Pressable>
      {canClear && <ClearField label={label} onClear={() => { onClear(); button.ref.current?.focus(); }} className="end-0.75" />}
      <PickerFrame {...frame} label={label} hugsItsContent align="start" initialFocus="[data-value][tabindex='0']" className="w-[272px] p-2.5">
        <MonthOfDays value={value} month={month} min={min} max={max} onMonth={setMonth} onPick={(date) => { onValueChange(date); close(true); }} />
      </PickerFrame>
    </span>
  );
}
