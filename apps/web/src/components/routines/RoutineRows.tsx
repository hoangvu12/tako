import { useId, useRef, useState, type ComponentProps, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { imeComposing } from "@/lib/send-key";
import { phoneApp } from "@/lib/store-app";
import { ChevronRight } from "../../icons";
import { fieldCls, rowCls } from "../bot-panel/rows";
import { TimeField } from "./RoutineForm";

export const pillCls = "tako-press inline-flex h-7 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-ink/[0.08] px-3 text-[13px] font-medium leading-[18px] text-ink enabled:hover:bg-ink/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-50 in-[.tako-mobile]:h-9 in-[.tako-mobile]:text-[15px]";
export const primaryPillCls = cn(pillCls, "bg-ink text-app enabled:hover:bg-ink/90");
export const selectCls = cn(
  "my-0 mr-0 h-7 max-w-[240px] gap-1.5 rounded-full border-0 bg-ink/[0.08] py-0 pl-3 pr-2 font-medium tracking-normal hover:bg-ink/[0.12] aria-expanded:bg-ink/[0.12]",
  "[&_svg]:-translate-y-px in-[.tako-mobile]:[&_svg]:translate-y-0",
  "in-[.tako-mobile]:bg-transparent in-[.tako-mobile]:px-0 in-[.tako-mobile]:text-[15px] in-[.tako-mobile]:font-normal in-[.tako-mobile]:text-ink-secondary",
);
const rowFieldCls = cn(fieldCls, "flex-none tabular-nums in-[.tako-mobile]:h-9 in-[.tako-mobile]:text-[16px]");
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
      <button type="button" data-routine-row={name} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}
        className={cn(rowCls, "w-full cursor-pointer text-start in-[.tako-mobile]:gap-x-1! enabled:hover:bg-ink/[0.035] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus")}>
        <span data-row-title="" className="shrink-0 text-[13px] font-medium leading-[18px] text-ink">{label}</span>
        <span className="min-w-0 flex-1 truncate text-end text-[13px] leading-[18px] text-ink-secondary in-[.tako-mobile]:text-[15px]">{value}</span>
        <ChevronRight size={14} aria-hidden="true" className={cn("shrink-0 -translate-y-px text-ink-tertiary in-[.tako-mobile]:translate-y-0", open && "rotate-90")} />
      </button>
      {open && <div id={id} className="contents">{children}</div>}
    </>
  );
}

export function SavedField({ value, onSave, className, ...rest }: Omit<ComponentProps<"input">, "value" | "onChange"> & { value: string; onSave: (text: string) => void }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  return (
    <input
      {...rest}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => { if (text.trim() !== value) onSave(text.trim()); }}
      onKeyDown={(event) => { if (event.key === "Enter" && !imeComposing(event.nativeEvent)) event.currentTarget.blur(); }}
      className={cn(rowFieldCls, className)}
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
  return <input type="date" aria-label={label} value={value} onChange={(event) => onSave(event.target.value)} className={rowFieldCls} />;
}
