import { useRef, useState } from "react";

import { TextField, type TextFieldProps } from "@/components/atoms/TextField";
import { cn } from "@/lib/cn";
import { imeComposing } from "@/lib/ime-composing";
import { phoneApp } from "@/lib/store-app";
import { DateField } from "./DateField";
import { TimeField } from "./RoutineForm";

export function SavedField({ value, onSave, className, ...rest }: Omit<TextFieldProps, "value" | "onValueChange" | "size"> & { value: string; onSave: (text: string) => void }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  return (
    <TextField
      {...rest}
      size="row"
      value={text}
      onValueChange={setText}
      onBlur={() => { if (text.trim() !== value) onSave(text.trim()); }}
      onKeyDown={(event) => { if (event.key === "Enter" && !imeComposing(event.nativeEvent)) event.currentTarget.blur(); }}
      className={cn("flex-none", className)}
    />
  );
}

export function SavedTime({ value, onSave, label }: { value: string; onSave: (time: string | null) => void; label?: string }) {
  const typed = useRef<string | null>(value);
  if (phoneApp()) return <TimeField value={value} onChange={onSave} label={label} />;
  return (
    <span
      className="contents"
      onBlur={() => { if (typed.current !== value) onSave(typed.current); }}
      onKeyDown={(event) => { if (event.key === "Enter" && !imeComposing(event.nativeEvent)) (event.target as HTMLElement).blur(); }}
    >
      <TimeField value={value} onChange={(time) => { typed.current = time; }} label={label} />
    </span>
  );
}

export function SavedDate({ value, onSave, label }: { value: string; onSave: (date: string) => void; label: string }) {
  return <DateField size="row" label={label} value={value} onValueChange={onSave} className="w-auto flex-none" />;
}
