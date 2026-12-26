import { useState } from "react";

import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { imeComposing } from "@/lib/send-key";
import { phoneApp } from "@/lib/store-app";
import { fieldCls } from "../bot-panel/rows";
import { deviceHourCycle } from "@/lib/format-time";

/** "9", "9pm", "9:30 am", "21:30", "930", "24:00" -> "HH:MM", or null. */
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

export function TimeField({ value, onChange, label = t("routines.inline.time"), mayBeEmpty = false }: { value: string; onChange: (time: string | null) => void; label?: string; mayBeEmpty?: boolean }) {
  const [text, setText] = useState(() => value && shownTime(value));
  const [bad, setBad] = useState(false);
  if (phoneApp()) {
    return (
      <input
        type="time"
        data-routine-time=""
        aria-label={label}
        value={value}
        onChange={(event) => { if (event.target.value) onChange(event.target.value); }}
        className={cn(fieldCls, "w-auto flex-none")}
      />
    );
  }
  const commit = () => {
    if (mayBeEmpty && !text.trim()) return;
    const time = parseTypedTime(text);
    if (!time) return setBad(true);
    setBad(false);
    onChange(time);
    setText(shownTime(time));
  };
  return (
    <input
      type="text"
      data-routine-time=""
      aria-label={label}
      aria-invalid={bad || undefined}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        setBad(false);
        onChange(parseTypedTime(event.target.value));
      }}
      onBlur={commit}
      onKeyDown={(event) => { if (event.key === "Enter" && !imeComposing(event.nativeEvent)) { event.preventDefault(); commit(); } }}
      className={cn(fieldCls, "w-[7.5rem] flex-none", bad && "border-danger")}
    />
  );
}
