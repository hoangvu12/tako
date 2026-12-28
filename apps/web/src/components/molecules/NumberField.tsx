import { NumberInput, NumberInputControl, NumberInputDecrement, NumberInputGroup, NumberInputIncrement } from "@ui-sdk/react/number-input";
import { Minus, Plus } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { FIELD_WORDS, fieldBox } from "@/components/atoms/field-look";
import { IconButton } from "@/components/atoms/IconButton";

export function NumberField({ label, value, onValueChange, min, max, step, disabled }: {
  label: string;
  value: number;
  onValueChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
}) {
  return (
    <NumberInput value={value} onValueChange={(next) => { if (next !== null) onValueChange(next); }} min={min} max={max} step={step} disabled={disabled} className="shrink-0">
      <NumberInputGroup aria-label={label} className={cn(fieldBox({}), "flex h-10 items-center gap-0.5 px-1.5 touch:h-11 data-disabled:opacity-[var(--answer-strength,50%)]")}>
        <NumberInputDecrement render={({ children, ...button }) => <IconButton {...button} label={t("uiCard.fewer")} size="row">{children}</IconButton>}><Minus size={14} /></NumberInputDecrement>
        <NumberInputControl aria-label={label} className={cn(FIELD_WORDS, "h-full w-12 bg-transparent text-center text-body font-medium tabular-nums")} />
        <NumberInputIncrement render={({ children, ...button }) => <IconButton {...button} label={t("uiCard.more")} size="row">{children}</IconButton>}><Plus size={14} /></NumberInputIncrement>
      </NumberInputGroup>
    </NumberInput>
  );
}
