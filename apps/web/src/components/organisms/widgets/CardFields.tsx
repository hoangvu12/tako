import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { Checkbox } from "@/components/atoms/Checkbox";
import { ChoiceLabel } from "@/components/atoms/ChoiceLabel";
import { TextField } from "@/components/atoms/TextField";
import { Problem } from "@/components/molecules/Problem";
import { t } from "@/lib/i18n";

export const CARD_CAPTION = "ms-0.5 block text-small text-ink-secondary";
export const CARD_FIELD_SHARE = "1 1 160px";
export const ROOM_FOR_A_TIME = "min(190px, 100%)";
export const ANSWERED = "[--answer-strength:72%]";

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

function rightAnswer(type: string | undefined, name: string): string {
  if (type === "email") return t("settings.profile.emailShape");
  if (type === "number") return t("connectApps.field.number", { field: name });
  return t("uiCard.checkFailed");
}

export function saysItIsWrong(field: HTMLInputElement): boolean {
  return !field.validity.valueMissing && !field.checkValidity();
}

export function CardTextField({ wrong, type, ...field }: Omit<ComponentProps<typeof TextField>, "size" | "onBlur" | "dir" | "step" | "aria-label"> & { "aria-label": string }) {
  const [isIllTyped, setIllTyped] = useState(false);
  const problemId = useId();
  const check = ({ validity }: HTMLInputElement) => setIllTyped(!validity.valid && !validity.valueMissing);
  return (
    <div className="flex w-full min-w-0 flex-col gap-1.5">
      <TextField
        {...field}
        type={type}
        step={type === "number" ? "any" : undefined}
        size="card"
        dir="auto"
        wrong={wrong || isIllTyped}
        aria-describedby={isIllTyped ? problemId : field["aria-describedby"]}
        onInvalid={({ currentTarget }) => check(currentTarget)}
        onInput={({ currentTarget }) => { if (isIllTyped) check(currentTarget); }}
        onBlur={({ currentTarget }) => {
          const isPressingAButton = document.querySelector("button:active") !== null;
          if (isPressingAButton) window.addEventListener("click", () => check(currentTarget), { once: true });
          else check(currentTarget);
        }}
      />
      {isIllTyped && <Problem at="inline" id={problemId} className="ms-0.5">{rightAnswer(type, field["aria-label"])}</Problem>}
    </div>
  );
}
