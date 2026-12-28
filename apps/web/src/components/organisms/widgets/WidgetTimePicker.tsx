import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Popover } from "@/components/molecules/Popover";
import { popupRow } from "@/components/molecules/popup-look";
import { Check, ChevronDown, Clock, X } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { widgetNumber, widgetString, type WidgetNode } from "../../../../../../packages/shared/widget";
import { useWidgetField, WIDGET_BARE, WIDGET_FIELD, WIDGET_FIELD_ACTION } from "./WidgetControls";

const DAY = 24 * 60;

function minutesOf(time: string | undefined): number | undefined {
  const match = time ? /^(\d{1,2}):(\d{2})$/.exec(time) : null;
  const minutes = match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
  return minutes !== undefined && minutes < DAY && Number(match![2]) < 60 ? minutes : undefined;
}

const timeOf = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export function widgetTime(value: string): string {
  const minutes = minutesOf(value.trim());
  return minutes === undefined ? "" : timeOf(minutes);
}

export function widgetTimeSlots(node: WidgetNode, held = ""): string[] {
  const from = minutesOf(widgetString(node, "min")) ?? 0;
  const to = minutesOf(widgetString(node, "max")) ?? DAY - 1;
  const step = widgetNumber(node, "step") ?? 15;
  const slots: string[] = [];
  for (let at = from; at <= to; at += step) slots.push(timeOf(at));
  const value = minutesOf(held);
  if (value !== undefined && value >= from && value <= to && !slots.includes(timeOf(value))) {
    slots.push(timeOf(value));
    slots.sort();
  }
  return slots;
}

let format: Intl.DateTimeFormat | undefined;

export function widgetTimeLabel(time: string): string {
  const minutes = minutesOf(time);
  if (minutes === undefined) return time;
  format ??= new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  return format.format(new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60));
}

function nearNow(slots: string[]): number {
  const now = new Date();
  const at = slots.findIndex((slot) => (minutesOf(slot) ?? 0) >= now.getHours() * 60 + now.getMinutes());
  return at >= 0 ? at : slots.length - 1;
}

function seek(slots: string[], typed: string): number {
  const text = typed.toLowerCase().replace(/[\s:.]/g, "");
  const digits = typed.replace(/\D/g, "");
  return slots.findIndex((slot) => {
    const plain = slot.replace(":", "");
    return widgetTimeLabel(slot).toLowerCase().replace(/[\s:.]/g, "").startsWith(text)
      || (digits.length > 0 && (plain.startsWith(digits) || plain.replace(/^0/, "").startsWith(digits)));
  });
}

const keepFocusOnTrigger = (event: MouseEvent) => event.preventDefault();
const keepSpaceFromPressingAgain = (event: KeyboardEvent) => { if (event.key === " ") event.preventDefault(); };

function TimeRows({ node, value, active, listId, onActive, onTake }: { node: WidgetNode; value: string; active: number; listId: string; onActive: (index: number) => void; onTake: (slot: string) => void }) {
  const slots = widgetTimeSlots(node, value);
  const chosen = value ? slots.indexOf(value) : -1;
  const opened = useRef(false);
  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: opened.current ? "nearest" : "center" });
    opened.current = true;
  }, [active, listId]);
  return slots.map((slot, index) => (
    <div
      key={slot}
      id={`${listId}-${index}`}
      role="option"
      aria-selected={index === chosen}
      data-index={index}
      data-value={slot}
      data-highlighted={index === active ? "" : undefined}
      onMouseMove={() => index !== active && onActive(index)}
      onClick={() => onTake(slot)}
      className={cn(popupRow(true), "tabular-nums")}
    >
      <span className="min-w-0 flex-1 truncate">{widgetTimeLabel(slot)}</span>
      {index === chosen && <Check aria-hidden="true" size={12} className="shrink-0" />}
    </div>
  ));
}

export function WidgetTimePicker({ node, bare }: { node: WidgetNode; bare: boolean }) {
  const field = useWidgetField(node);
  const listId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const typed = useRef({ text: "", at: 0 });
  const value = widgetTime(field.text);
  const showing = open && !field.disabled;

  const show = (at?: number) => {
    const slots = widgetTimeSlots(node, value);
    if (field.disabled || !slots.length) return;
    const chosen = value ? slots.indexOf(value) : -1;
    setActive(at ?? (chosen >= 0 ? chosen : nearNow(slots)));
    setOpen(true);
  };
  const take = (slot: string | undefined) => {
    if (slot) field.set(slot);
    setOpen(false);
  };

  const jump = (key: string): boolean => {
    if (key.length !== 1 || !/[\d:apm.]/i.test(key)) return false;
    const now = Date.now();
    const text = (now - typed.current.at < 900 ? typed.current.text : "") + key;
    typed.current = { text, at: now };
    const at = seek(widgetTimeSlots(node, value), text);
    if (at < 0) return true;
    if (showing) setActive(at);
    else show(at);
    return true;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (field.disabled || event.ctrlKey || event.metaKey || (event.altKey && event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    const hour = Math.max(1, Math.round(60 / Math.max(1, widgetNumber(node, "step") ?? 15)));
    const step: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: hour, PageUp: -hour };
    if (!showing) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        show();
      } else if (jump(event.key)) event.preventDefault();
      return;
    }
    const slots = widgetTimeSlots(node, value);
    const last = slots.length - 1;
    if (event.key in step) setActive((at) => Math.min(last, Math.max(0, at + step[event.key]!)));
    else if (event.key === "Home") setActive(0);
    else if (event.key === "End") setActive(last);
    else if (event.key === "Enter" || event.key === " ") take(slots[active]);
    else if (event.key === "Tab") {
      setOpen(false);
      return;
    } else if (!jump(event.key)) return;
    event.preventDefault();
  };

  const { required, ...control } = field.control;
  const shown = value ? widgetTimeLabel(value) : widgetString(node, "placeholder") ?? t("widget.time.choose");
  return (
    <span className={cn("min-w-0 items-center gap-1", bare ? "inline-flex" : "flex w-full")}>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        {...control}
        aria-required={required || undefined}
        aria-haspopup="listbox"
        aria-expanded={showing}
        aria-controls={showing ? listId : undefined}
        aria-activedescendant={showing ? `${listId}-${active}` : undefined}
        value={value}
        onClick={() => (showing ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        onKeyUp={keepSpaceFromPressingAgain}
        className={cn(
          bare ? WIDGET_BARE : WIDGET_FIELD, "relative flex items-center gap-2 text-start focus-visible:outline-none",
          bare ? "px-2" : "pe-8", showing && "bg-ink/[0.07]",
        )}
      >
        <Clock aria-hidden="true" size={14} className="shrink-0 text-ink-secondary" />
        <span className={cn("min-w-0 truncate tabular-nums", !bare && "flex-1", !value && "font-normal text-ink-tertiary")}>{shown}</span>
        {!bare && <ChevronDown aria-hidden="true" size={14} className="pointer-events-none absolute end-3 text-ink-tertiary" />}
      </button>
      {node.clearable === true && value && !field.disabled && (
        <button type="button" aria-label={t("widget.clear", { label: control["aria-label"] })} onClick={() => field.set("")} className={WIDGET_FIELD_ACTION}>
          <X aria-hidden="true" size={14} />
        </button>
      )}
      <Popover
        open={showing}
        onClose={() => setOpen(false)}
        anchor={trigger}
        id={listId}
        role="listbox"
        label={t("widget.time.options", { label: control["aria-label"] })}
        align="start"
        initialFocus="none"
        onMouseDown={keepFocusOnTrigger}
        className="max-h-[min(270px,var(--available-height))] w-[max(168px,var(--anchor-width))] gap-0.5 overflow-y-auto overscroll-contain p-1.5"
      >
        <TimeRows node={node} value={value} active={active} listId={listId} onActive={setActive} onTake={take} />
      </Popover>
    </span>
  );
}
