import type { ReactNode } from "react";
import { Radio as RadioPart, RadioGroup as RadioGroupPart, RadioIndicator } from "@ui-sdk/react/radio";
import { cn } from "@/lib/cn";

export function RadioGroup<V extends string>({ value, onValueChange, label, chooses = "on-arrow", disabled, children, className }: {
  value: V | null;
  onValueChange: (value: V) => void;
  label: string;
  chooses?: "on-arrow" | "on-press";
  disabled?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <RadioGroupPart
      aria-label={label}
      value={value}
      disabled={disabled}
      onValueChange={(next, change) => {
        if (chooses === "on-press" && change.reason === "list-navigation") return change.cancel();
        if (next !== null) onValueChange(next as V);
      }}
      className={className}
    >
      {children}
    </RadioGroupPart>
  );
}

export function Radio({ value, disabled, id, className, ...named }: {
  value: string;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  className?: string;
}) {
  return (
    <RadioPart
      {...named}
      id={id}
      value={value}
      disabled={disabled}
      className={cn(
        "relative inline-flex size-4 shrink-0 items-center justify-center rounded-full not-forced-colors:outline-none transition-[background-color] duration-fast ease-[ease] forced-colors:border",
        "touch:before:absolute touch:before:-inset-3.5 touch:before:content-[''] off:opacity-50",
        "bg-fill-pressed ready:hover:bg-ink/18 data-checked:[--focus-tint:var(--color-focus-on-primary)] data-checked:bg-primary data-checked:text-primary-ink data-checked:ready:hover:bg-primary-hover",
        className,
      )}
    >
      <RadioIndicator className="size-1.5 rounded-full bg-current forced-colors:bg-[CanvasText]" />
    </RadioPart>
  );
}
