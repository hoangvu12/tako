import { useId, useRef, useState, type ReactNode } from "react";

import { Pressable } from "@/components/atoms/Pressable";
import { TextField, type TextFieldProps } from "@/components/atoms/TextField";
import { cn } from "@/lib/cn";
import { imeComposing } from "@/lib/send-key";
import { phoneApp } from "@/lib/store-app";
import { ChevronRight } from "@/icons";
import { rowCls } from "./rows";
import { TimeField } from "./RoutineForm";

const noteCls = "m-0 text-pretty text-[12px] leading-4 in-[.tako-mobile]:text-[14px] in-[.tako-mobile]:leading-5";

export function Surface({ className, children, ...rest }: { className?: string; children: ReactNode; "data-routine-card"?: string }) {
  return (
    <div {...rest} data-panel-card-surface="" className={cn("mt-4 flex flex-col overflow-hidden rounded-[14px] bg-ink/[0.04] py-1 [--row-min:44px] [--row-radius:0px] [--row-x:14px]", className)}>
      {children}
    </div>
  );
}

export function Row({ name, label, hint, error, stacks = false, children }: { name: string; label: string; hint?: string; error?: string; stacks?: boolean; children: ReactNode }) {
  return (
    <div data-routine-row={name} className={cn(rowCls, stacks && "flex-wrap")}>
      <div className={cn("min-w-0 flex-1", stacks && "basis-auto")}>
        <div data-row-title="" className="text-[13px] font-medium leading-[18px] text-ink">{label}</div>
        {(error || hint) && <div className="grid *:col-start-1 *:row-start-1">
          {hint && <p className={cn(noteCls, "text-ink-secondary", error && "invisible")}>{hint}</p>}
          {error && <p role="alert" className={cn(noteCls, "text-danger")}>{error}</p>}
        </div>}
      </div>
      <div className="flex min-w-0 max-w-full items-center justify-end gap-2 text-[13px] leading-[18px] text-ink-secondary in-[.tako-mobile]:text-[15px]">{children}</div>
    </div>
  );
}

export function ExpandRow({ name, label, value, children }: { name: string; label: string; value: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <Pressable look="row" data-routine-row={name} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}
        className={cn(rowCls, "in-[.tako-mobile]:gap-x-1!")}>
        <span data-row-title="" className="shrink-0 text-[13px] font-medium leading-[18px] text-ink">{label}</span>
        <span className="min-w-0 flex-1 truncate text-end text-[13px] leading-[18px] text-ink-secondary in-[.tako-mobile]:text-[15px]">{value}</span>
        <ChevronRight size={14} aria-hidden="true" className={cn("shrink-0 -translate-y-px text-ink-tertiary in-[.tako-mobile]:translate-y-0", open && "rotate-90")} />
      </Pressable>
      {open && <div id={id} className="contents">{children}</div>}
    </>
  );
}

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
  return <TextField size="row" type="date" aria-label={label} value={value} onValueChange={onSave} className="w-auto flex-none" />;
}
