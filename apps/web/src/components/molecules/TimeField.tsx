import { useState } from "react";

import { fieldBox, fieldSize } from "@/components/atoms/field-look";
import { BareField } from "@/components/atoms/BareField";
import { TextField } from "@/components/atoms/TextField";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { deviceHourCycle } from "@/lib/format-time";

export function parseTypedTime(text: string): string | null {
  const m = /^\s*(\d{1,2})(?:[:.\s]?(\d{2}))?\s*([ap])?\.?\s*m?\.?\s*$/i.exec(text);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  const half = m[3]?.toLowerCase();
  if (hour === 24 && minute === 0 && !half) hour = 0;
  if (minute > 59 || hour > 23 || (half && (hour < 1 || hour > 12))) return null;
  if (half === "p" && hour < 12) hour += 12;
  if (half === "a" && hour === 12) hour = 0;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

const shownTime = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return new Date(2026, 0, 1, h ?? 0, m ?? 0).toLocaleTimeString(activeLocale(), { hour: "numeric", minute: "2-digit", hourCycle: deviceHourCycle() });
};

export function TimeField({ value, onChange, label = t("routines.inline.time") }: { value: string; onChange: (time: string | null) => void; label?: string }) {
  const [text, setText] = useState(() => value && shownTime(value));
  const [bad, setBad] = useState(false);
  if (phoneApp()) {
    return (
      <span className={cn("relative flex flex-none items-center justify-center tabular-nums text-ink phone-typing:text-base", fieldBox({}), fieldSize("row"), "w-auto min-w-[104px] px-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus has-disabled:opacity-50")}>
        <span aria-hidden="true">{value && shownTime(value)}</span>
        <BareField type="time" data-routine-time="" aria-label={label} value={value} onValueChange={(time) => { if (time) onChange(time); }} className="absolute inset-x-0 -inset-y-1 opacity-0" />
      </span>
    );
  }
  const commit = () => {
    const time = parseTypedTime(text);
    if (!time) return setBad(true);
    setBad(false);
    onChange(time);
    setText(shownTime(time));
  };
  return (
    <TextField
      size="row"
      data-routine-time=""
      aria-label={label}
      wrong={bad}
      value={text}
      onValueChange={(typed) => {
        setText(typed);
        setBad(false);
        onChange(parseTypedTime(typed));
      }}
      onBlur={commit}
      onEnter={commit}
      className="w-[7.5rem] flex-none"
    />
  );
}
