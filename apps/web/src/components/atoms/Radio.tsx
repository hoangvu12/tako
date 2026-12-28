import { createContext, use, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { Radio as RadioPart, RadioGroup as RadioGroupPart, RadioIndicator } from "@ui-sdk/react/radio";
import { cn } from "@/lib/cn";
import { CHOICE_ROW, CHOICE_WRONG } from "./choice-look";
import { AROUND_A_BOX_ALONE } from "./touch-area";

const CIRCLE = "inline-flex size-4 shrink-0 items-center justify-center rounded-full";
const DOT = "size-1.5 rounded-full bg-current forced-colors:bg-[CanvasText]";

const Group = createContext({ isOff: false, choosesOnArrow: true });

function useGroupChoice(disabled = false) {
  const { isOff, choosesOnArrow } = use(Group);
  return {
    disabled: disabled || isOff,
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !["Enter", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const radio = event.currentTarget;
      if (event.key === "Enter") {
        if (!event.repeat) radio.click();
        return;
      }
      const radios = [...radio.closest("[role=radiogroup]")?.querySelectorAll<HTMLButtonElement>("[role=radio]:not(:disabled)") ?? []];
      const outermost = event.key === "Home" ? radios[0] : radios.at(-1);
      outermost?.focus();
      if (choosesOnArrow && outermost?.getAttribute("aria-checked") !== "true") outermost?.click();
    },
  };
}

type Named = { label: string; "aria-labelledby"?: undefined } | { label?: undefined; "aria-labelledby": string };

export function RadioGroup<V extends string>({ value, onValueChange, label, chooses = "on-arrow", wrong, disabled = false, children, ...group }: {
  value: V | null;
  onValueChange: (value: V) => void;
  chooses?: "on-arrow" | "on-press";
  wrong?: boolean;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  "aria-describedby"?: string;
  children: ReactNode;
  className?: string;
} & Named) {
  return (
    <RadioGroupPart
      {...group}
      disabled={disabled}
      aria-label={label}
      aria-invalid={wrong || undefined}
      value={value}
      onValueChange={(next, change) => {
        if (chooses === "on-press" && change.reason === "list-navigation") return change.cancel();
        if (next !== null) onValueChange(next as V);
      }}
    >
      <Group value={{ isOff: disabled, choosesOnArrow: chooses === "on-arrow" }}>{children}</Group>
    </RadioGroupPart>
  );
}

export function Radio({ value, disabled, fades = true, wrong, id, className, ...named }: {
  value: string;
  disabled?: boolean;
  fades?: boolean;
  wrong?: boolean;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  className?: string;
}) {
  const choice = useGroupChoice(disabled);
  return (
    <RadioPart
      {...named}
      {...choice}
      id={id}
      value={value}
      className={cn(
        CIRCLE, "relative not-forced-colors:outline-none transition-[background-color] duration-fast ease-[ease] forced-colors:border",
        AROUND_A_BOX_ALONE, fades && "off:opacity-[var(--answer-strength,50%)]",
        wrong ? CHOICE_WRONG : "bg-fill-pressed ready:hover:bg-ink/18",
        "data-checked:[--focus-tint:var(--color-focus-on-primary)] data-checked:bg-primary data-checked:text-primary-ink data-checked:ready:hover:bg-primary-hover",
        className,
      )}
    >
      <RadioIndicator className={DOT} />
    </RadioPart>
  );
}

export function RadioRow({ className, disabled, ...row }: Pick<ComponentProps<typeof RadioPart>, "value" | "disabled" | "style" | "title" | "onClick" | "children"> & { className?: string }) {
  return <RadioPart {...row} {...useGroupChoice(disabled)} className={cn(CHOICE_ROW, className)} />;
}

export function RadioMark({ chosen, wrong }: { chosen: boolean; wrong?: boolean }) {
  return (
    <span aria-hidden="true" className={cn(CIRCLE, "forced-colors:border", chosen ? "bg-primary text-primary-ink" : wrong ? CHOICE_WRONG : "bg-fill-pressed")}>
      {chosen && <span className={DOT} />}
    </span>
  );
}
