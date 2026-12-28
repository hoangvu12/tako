import type { ComponentProps, ReactNode } from "react";
import { Checkbox as CheckboxPart, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Check, Minus } from "@/icons";
import { cn } from "@/lib/cn";
import { CHOICE_ROW, CHOICE_WRONG } from "./choice-look";
import { AROUND_A_BOX_ALONE } from "./touch-area";

export interface CheckboxProps extends Omit<ComponentProps<"button">, "children" | "className" | "style" | "role" | "type" | "defaultValue" | "onChange" | "value"> {
  checked: boolean | "some";
  onCheckedChange: (checked: boolean) => void;
  wrong?: boolean;
  required?: boolean;
  value?: string;
  className?: string;
}

export function Checkbox({ checked, onCheckedChange, wrong, className, ...button }: CheckboxProps) {
  return (
    <CheckboxPart
      {...button}
      checked={checked === "some" ? "indeterminate" : checked}
      onCheckedChange={(next) => onCheckedChange(next === true)}
      aria-invalid={wrong || undefined}
      className={cn(
        "relative inline-flex size-4 shrink-0 items-center justify-center rounded-[5px] not-forced-colors:outline-none transition-[background-color] duration-fast ease-[ease] forced-colors:border",
        AROUND_A_BOX_ALONE, "off:opacity-[var(--answer-strength,50%)]",
        wrong ? CHOICE_WRONG : "bg-fill-pressed ready:hover:bg-ink/18",
        "data-checked:[--focus-tint:var(--color-focus-on-primary)] data-checked:bg-primary data-checked:text-primary-ink data-checked:ready:hover:bg-primary-hover data-indeterminate:[--focus-tint:var(--color-focus-on-primary)] data-indeterminate:bg-primary data-indeterminate:text-primary-ink",
        className,
      )}
    >
      <CheckboxIndicator className="inline-flex">
        {checked === "some" ? <Minus size={12} aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}
      </CheckboxIndicator>
    </CheckboxPart>
  );
}

export function CheckboxRow({ onCheckedChange, className, ...row }: Omit<CheckboxProps, "checked" | "wrong"> & { checked: boolean; children: ReactNode }) {
  return <CheckboxPart {...row} onCheckedChange={(next) => onCheckedChange(next === true)} className={cn(CHOICE_ROW, className)} />;
}

export function CheckboxMark({ checked }: { checked: boolean }) {
  return (
    <span aria-hidden="true" className={cn("inline-flex size-4 shrink-0 items-center justify-center rounded-[5px] forced-colors:border", checked ? "bg-primary text-primary-ink" : "bg-fill-pressed")}>
      {checked && <Check size={12} />}
    </span>
  );
}
