import { useState, type ComponentProps, type ReactNode } from "react";
import { Checkbox } from "@/components/atoms/Checkbox";
import { ChoiceLabel } from "@/components/atoms/ChoiceLabel";
import { TextField } from "@/components/atoms/TextField";

export const CARD_CAPTION = "ms-0.5 block text-small text-ink-secondary";
export const CARD_FIELD_SHARE = "1 1 160px";

export function CardCaption({ id, htmlFor, children }: { id?: string; htmlFor?: string; children: ReactNode }) {
  return htmlFor
    ? <label id={id} htmlFor={htmlFor} dir="auto" className={CARD_CAPTION}>{children}</label>
    : <div id={id} dir="auto" className={CARD_CAPTION}>{children}</div>;
}

export function CardCheckbox({ label, ...box }: ComponentProps<typeof Checkbox> & { label?: string }) {
  return (
    <ChoiceLabel size="card" className="py-3" box={<Checkbox {...box} />}>
      {label && <span dir="auto" className="min-w-0 flex-1">{label}</span>}
    </ChoiceLabel>
  );
}

export function CardTextField({ wrong, ...field }: Omit<ComponentProps<typeof TextField>, "size" | "onBlur" | "dir">) {
  const [isIllTyped, setIllTyped] = useState(false);
  return (
    <TextField
      {...field}
      size="card"
      dir="auto"
      wrong={wrong || isIllTyped}
      onBlur={({ currentTarget: { validity } }) => setIllTyped(!validity.valid && !validity.valueMissing)}
    />
  );
}
