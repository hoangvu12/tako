import type { CSSProperties, ReactNode } from "react";
import { Slider as SliderPart, SliderControl, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";
import { cn } from "@/lib/cn";

type Told = (value: number) => void;
const changes = (onValueChange: Told, onRelease: Told | undefined) => ({
  onValueChange: (next: number, { reason }: { reason: string }) => {
    onValueChange(next);
    const isAScreenReadersStep = reason === "accessibility-adjust";
    if (isAScreenReadersStep) onRelease?.(next);
  },
  onValueCommit: (next: number) => onRelease?.(next),
});

export function Slider({ value, onValueChange, onRelease, min = 0, max = 100, step = 1, label, valueText, dots = [], tint = "var(--color-accent)", fill = "from-start", disabled, className }: {
  value: number;
  onValueChange: (value: number) => void;
  onRelease?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  valueText: (value: number) => string;
  dots?: readonly number[];
  tint?: string;
  fill?: "from-start" | "none";
  disabled?: boolean;
  className?: string;
}) {
  const share = (at: number) => max === min ? 0 : (at - min) / (max - min);
  const filled = fill === "from-start" && !disabled;
  return (
    <SliderPart
      value={value}
      {...changes(onValueChange, onRelease)}
      min={min}
      max={max}
      step={step}
      format={valueText}
      thumbAlignment="edge"
      disabled={disabled}
      style={{ "--slider-share": share(value), "--slider-tint": `color-mix(in srgb, ${tint} 82%, black)` } as CSSProperties}
      className={cn("[--slider-knob:16px] touch:[--slider-knob:20px] off:opacity-[var(--answer-strength,45%)]", className)}
    >
      <SliderControl
        data-stop-slider=""
        className="relative cursor-pointer rounded-full bg-fill touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-3 touch:before:content-[''] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus off:cursor-default forced-colors:border"
      >
        <SliderTrack className="h-(--slider-knob)">
          {filled && (
            <span aria-hidden="true" className="absolute inset-y-0 start-0 w-[calc(var(--slider-knob)+var(--slider-share)*(100%-var(--slider-knob)))] rounded-full bg-(--slider-tint) forced-colors:bg-[Highlight]" />
          )}
          {dots.filter((dot) => disabled || Math.abs(dot - value) > step / 2).map((dot) => (
            <span
              key={dot}
              aria-hidden="true"
              data-slider-dot=""
              style={{ "--dot-share": share(dot) } as CSSProperties}
              className={cn(
                "absolute start-[calc(var(--slider-knob)/2+var(--dot-share)*(100%-var(--slider-knob)))] top-1/2 size-[3.5px] -translate-1/2 rounded-full rtl:translate-x-1/2",
                filled && dot < value ? "bg-black/28" : "bg-ink/55",
              )}
            />
          ))}
          <SliderThumb aria-label={label} className="flex size-(--slider-knob) items-center justify-center off:invisible">
            <span
              aria-hidden="true"
              data-slider-knob=""
              className={cn("size-[calc(var(--slider-knob)-2px)] rounded-full forced-colors:bg-[ButtonText]", fill === "none" ? "inset-ring-2 inset-ring-ink/66" : "bg-white")}
            />
          </SliderThumb>
        </SliderTrack>
      </SliderControl>
    </SliderPart>
  );
}

export function BareSlider({ value, onValueChange, onRelease, max, step, label, valueText, disabled, children, className }: {
  value: number;
  onValueChange: (value: number) => void;
  onRelease?: (value: number) => void;
  max: number;
  step: number;
  label: string;
  valueText: (value: number) => string;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <SliderPart value={value} {...changes(onValueChange, onRelease)} max={max} step={step} format={valueText} disabled={disabled} className={cn("flex", className)}>
      <SliderControl data-stop-slider="" className="relative flex w-full cursor-pointer items-center rounded-square touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-1.5 touch:before:content-[''] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus off:cursor-default">
        <SliderTrack className="w-full">
          {children}
          <SliderThumb aria-label={label} className="h-full w-px opacity-0" />
        </SliderTrack>
      </SliderControl>
    </SliderPart>
  );
}
