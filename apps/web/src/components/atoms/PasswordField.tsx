import type { ComponentProps } from "react";
import { PasswordInput, PasswordInputControl, PasswordInputToggle } from "@ui-sdk/react/password-input";
import { Eye, EyeOff } from "@/icons";
import { cn } from "@/lib/cn";
import { imeComposing } from "@/lib/ime-composing";
import { FIELD_WORDS, fieldBox, fieldSize, type FieldLook } from "./field-look";

type FromInput = "id" | "ref" | "placeholder" | "autoFocus" | "spellCheck" | "readOnly" | "required" | "dir" | "maxLength" | "title" | "onPaste" | "onKeyDown" | "aria-label" | "aria-labelledby" | "aria-describedby";

export interface PasswordFieldProps extends FieldLook, Pick<ComponentProps<"input">, FromInput> {
  value: string;
  onValueChange: (value: string) => void;
  showLabel: string;
  autoComplete: "current-password" | "new-password" | "one-time-code" | "off";
  onEnter?: () => void;
  name?: string;
  disabled?: boolean;
  className?: string;
}

export function PasswordField({ value, onValueChange, showLabel, autoComplete, onEnter, onKeyDown, name, disabled, size = "window", wrong, className, ...input }: PasswordFieldProps) {
  return (
    <PasswordInput
      value={value}
      onValueChange={(next) => onValueChange(next)}
      autoComplete={autoComplete}
      name={name}
      disabled={disabled}
      className={cn("relative flex items-center has-[input:disabled]:opacity-50", fieldBox({ wrong }), fieldSize(size), "pe-8 touch:pe-11 drawer:pe-11", className)}
    >
      <PasswordInputControl
        spellCheck={false}
        {...input}
        aria-invalid={wrong || undefined}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (!onEnter || event.key !== "Enter" || event.defaultPrevented || imeComposing(event.nativeEvent)) return;
          event.preventDefault();
          onEnter();
        }}
        className={cn("h-full flex-1 bg-transparent", FIELD_WORDS)}
      />
      <PasswordInputToggle
        aria-label={showLabel}
        className="absolute end-1 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-square text-ink-secondary not-forced-colors:outline-none ready:hover:bg-fill ready:hover:text-ink keyboard:text-ink touch:end-0 touch:size-11"
      >
        {({ visible }) => visible ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
      </PasswordInputToggle>
    </PasswordInput>
  );
}
