import { useRef, type ComponentProps } from "react";
import { Input } from "@ui-sdk/react/input";
import { Calendar } from "@/icons";
import { cn } from "@/lib/cn";
import { ClearField } from "./ClearField";
import { FIELD_WORDS, fieldBox, fieldSize, type FieldLook } from "./field-look";

const PRESSED_ANYWHERE_OPENS_THE_CALENDAR =
  "[&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:p-0 [&::-webkit-calendar-picker-indicator]:size-full [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0";

export function DateField({ value, onValueChange, onClear, placeholder, wrong, className, ...input }: Pick<FieldLook, "wrong"> & Omit<ComponentProps<"input">, "size" | "type" | "className" | "style" | "value" | "defaultValue" | "onChange" | "ref"> & {
  value: string;
  onValueChange: (date: string) => void;
  onClear?: () => void;
  className?: string;
}) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <span className={cn("relative flex w-full min-w-0 items-center has-disabled:opacity-50", className)}>
      <Input
        {...input}
        ref={field}
        type="date"
        value={value}
        onValueChange={(next) => onValueChange(next)}
        aria-invalid={wrong || undefined}
        className={cn(
          "peer relative tabular-nums [color-scheme:var(--code-color-scheme)]", FIELD_WORDS, fieldBox({ wrong }), fieldSize("card"), "ps-8", onClear && "pe-16",
          PRESSED_ANYWHERE_OPENS_THE_CALENDAR, !value && (placeholder ? "text-transparent" : "text-ink-tertiary"), "focus:text-ink",
        )}
      />
      <Calendar aria-hidden="true" size={14} className="pointer-events-none absolute start-3 text-ink-secondary" />
      {!value && placeholder && <span aria-hidden="true" className="pointer-events-none absolute start-8 end-3 truncate text-body text-ink-tertiary peer-focus:hidden phone-typing:text-base">{placeholder}</span>}
      {onClear && value && !input.disabled && <ClearField label={input["aria-label"]} onClear={() => { onClear(); field.current?.focus(); }} className="end-7" />}
    </span>
  );
}
