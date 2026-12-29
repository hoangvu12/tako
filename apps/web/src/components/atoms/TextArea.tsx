import type { ComponentProps } from "react";
import { Textarea } from "@ui-sdk/react/textarea";
import { cn } from "@/lib/cn";
import { submitting, type SubmitKeys } from "./submit-keys";
import { FIELD_WORDS, fieldBox, type FieldLook } from "./field-look";

const SIZES = { window: "px-2.5 py-(--field-y) [--field-y:7px] text-label drawer:px-(--field-x,16px) drawer:[--field-y:12px]", card: "px-3 py-(--field-y) [--field-y:10px] text-body" } as const;

const heightOf = (rows: number | undefined) => rows && `calc(${rows}lh + 2 * var(--field-y))`;

export interface TextAreaProps extends Pick<FieldLook, "wrong">, SubmitKeys, Omit<ComponentProps<"textarea">, "className" | "style" | "value" | "defaultValue" | "onChange" | keyof SubmitKeys> {
  value: string;
  onValueChange: (value: string) => void;
  grows?: boolean;
  maxRows?: number;
  size?: keyof typeof SIZES;
  className?: string;
}

export function TextArea({ value, onValueChange, onSubmit, submitsWith, onKeyDown, grows, rows, maxRows, wrong, size = "window", className, ...textarea }: TextAreaProps) {
  return (
    <Textarea
      {...textarea}
      value={value}
      onValueChange={(next) => onValueChange(next)}
      onKeyDown={submitting({ onSubmit, submitsWith, onKeyDown })}
      autoResize={grows}
      rows={rows}
      aria-invalid={wrong || undefined}
      style={grows ? { minHeight: heightOf(rows), maxHeight: heightOf(maxRows) } : undefined}
      className={cn("block resize-none [scrollbar-width:thin] disabled:opacity-[var(--answer-strength,50%)]", FIELD_WORDS, fieldBox({ wrong }), SIZES[size], className)}
    />
  );
}
