import type { ComponentProps } from "react";
import { Input } from "@ui-sdk/react/input";
import { Textarea } from "@ui-sdk/react/textarea";
import { cn } from "@/lib/cn";
import { submitting, type SubmitKeys } from "./submit-keys";
import { FIELD_WORDS } from "./field-look";

export interface BareFieldProps extends Omit<ComponentProps<"input">, "style" | "value" | "defaultValue" | "onChange"> {
  value: string;
  onValueChange: (value: string) => void;
}

export function BareField({ value, onValueChange, className, ...input }: BareFieldProps) {
  return <Input type="text" {...input} value={value} onValueChange={(next) => onValueChange(next)} className={cn("bg-transparent", FIELD_WORDS, className)} />;
}

export interface BareTextAreaProps extends SubmitKeys, Omit<ComponentProps<"textarea">, "style" | "value" | "defaultValue" | "onChange" | keyof SubmitKeys> {
  value: string;
  onValueChange: (value: string) => void;
  grows?: boolean;
}

export function BareTextArea({ value, onValueChange, onSubmit, submitsWith, onKeyDown, grows = true, className, ...textarea }: BareTextAreaProps) {
  return (
    <Textarea
      {...textarea}
      value={value}
      onValueChange={(next) => onValueChange(next)}
      onKeyDown={submitting({ onSubmit, submitsWith, onKeyDown })}
      autoResize={grows}
      className={cn("block w-full resize-none bg-transparent", FIELD_WORDS, className)}
    />
  );
}
