import type { ComponentProps, ReactNode } from "react";
import { Input, InputGroup } from "@ui-sdk/react/input";
import { cn } from "@/lib/cn";
import { imeComposing } from "@/lib/ime-composing";
import { FIELD_WORDS, fieldBox, fieldSize, type FieldLook } from "./field-look";

export interface TextFieldProps extends FieldLook, Omit<ComponentProps<"input">, "size" | "className" | "style" | "value" | "defaultValue" | "onChange"> {
  value: string;
  onValueChange: (value: string) => void;
  onEnter?: () => void;
  start?: ReactNode;
  end?: ReactNode;
  className?: string;
}

export function TextField({ value, onValueChange, onEnter, onKeyDown, size = "window", wrong, start, end, className, ...input }: TextFieldProps) {
  const field = (look: string) => (
    <Input
      type="text"
      {...input}
      value={value}
      onValueChange={(next) => onValueChange(next)}
      aria-invalid={wrong || undefined}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (!onEnter || event.key !== "Enter" || event.defaultPrevented || imeComposing(event.nativeEvent)) return;
        event.preventDefault();
        onEnter();
      }}
      className={look}
    />
  );
  if (!start && !end) return field(cn("block disabled:opacity-[var(--answer-strength,50%)]", FIELD_WORDS, fieldBox({ wrong }), fieldSize(size), className));
  return (
    <InputGroup className={cn("flex items-center gap-1.5 text-ink-secondary has-disabled:opacity-[var(--answer-strength,50%)]", fieldBox({ wrong }), fieldSize(size), className)}>
      {start}
      {field(cn("h-full flex-1 bg-transparent", FIELD_WORDS))}
      {end}
    </InputGroup>
  );
}
