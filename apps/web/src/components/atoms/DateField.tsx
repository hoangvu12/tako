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
  const canClear = onClear && value && !input.disabled;
  return (
    <span className={cn("relative flex items-center has-disabled:opacity-50", fieldBox({ wrong }), fieldSize("card"), "px-0", canClear && "pe-10", className)}>
      <Input
        {...input}
        ref={field}
        type="date"
        value={value}
        onValueChange={(next) => onValueChange(next)}
        aria-invalid={wrong || undefined}
        className={cn(
          "peer relative h-full flex-1 bg-transparent ps-8 pe-3 tabular-nums [color-scheme:var(--code-color-scheme)]", FIELD_WORDS,
          PRESSED_ANYWHERE_OPENS_THE_CALENDAR, !value && (placeholder ? "text-transparent" : "text-ink-tertiary"), "focus:text-ink",
        )}
      />
      <Calendar aria-hidden="true" size={14} className="pointer-events-none absolute start-3 text-ink-secondary" />
      {!value && placeholder && <span aria-hidden="true" className="pointer-events-none absolute start-8 end-3 truncate text-body text-ink-tertiary peer-focus:hidden phone-typing:text-base">{placeholder}</span>}
      {canClear && <ClearField label={input["aria-label"]} onClear={() => { onClear(); field.current?.focus(); }} className="end-0.75" />}
    </span>
  );
}
