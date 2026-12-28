import { useEffect, useRef, type CSSProperties } from "react";
import { cn } from "@/lib/cn";

export interface StopSliderProps {
  min: number;
  max: number;
  step: number;
  value: number;
  dots: readonly number[];
  color: string;
  label: string;
  valueText: string;
  onChange: (value: number) => void;
  onRelease?: () => void;
  unfilled?: boolean;
  disabled?: boolean;
  fingerSized?: boolean;
  className?: string;
}

const along = (share: number) => `calc(var(--knob-room) + ${share} * (100% - 2 * var(--knob-room)))`;

export function StopSlider({ min, max, step, value, dots, color, label, valueText, onChange, onRelease, unfilled, disabled, fingerSized, className }: StopSliderProps) {
  const share = (position: number) => (max === min ? 0 : (position - min) / (max - min));
  const at = share(value);
  const input = useRef<HTMLInputElement>(null);
  const released = useRef(onRelease);
  released.current = onRelease;
  useEffect(() => {
    const range = input.current;
    if (!range) return;
    const letGo = () => released.current?.();
    range.addEventListener("change", letGo);
    return () => range.removeEventListener("change", letGo);
  }, []);
  return (
    <div data-stop-slider="" data-disabled={disabled || undefined} style={{ "--knob-room": "8px" } as CSSProperties}
      className={cn("relative h-4 rounded-full bg-ink/5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus data-disabled:opacity-45",
        fingerSized && "touch:h-5 touch:[--knob-room:10px]!", className)}>
      {!unfilled && !disabled && (
        <span aria-hidden="true" className="absolute inset-y-0 start-0 rounded-full"
          style={{ width: `calc(2 * var(--knob-room) + ${at} * (100% - 2 * var(--knob-room)))`, background: `color-mix(in srgb, ${color} 82%, #000)` }} />
      )}
      {dots.filter((dot) => disabled || Math.abs(dot - value) > step / 2).map((dot) => (
        <span key={dot} aria-hidden="true" data-slider-dot=""
          className={cn("absolute top-1/2 -ms-[1.75px] -mt-[1.75px] size-[3.5px] rounded-full", !unfilled && !disabled && dot < value ? "bg-black/28" : "bg-ink/55")}
          style={{ insetInlineStart: along(share(dot)) }} />
      ))}
      {!disabled && (
        <span aria-hidden="true" data-slider-knob=""
          className={cn("absolute top-px -ms-[7px] size-3.5 rounded-full", fingerSized && "touch:-ms-[9px] touch:size-[18px]",
            unfilled ? "inset-ring-2 inset-ring-ink/66" : "bg-white")}
          style={{ insetInlineStart: along(at) }} />
      )}
      <input
        ref={input}
        type="range"
        aria-label={label}
        aria-valuetext={valueText}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
        className="absolute inset-0 m-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
      />
    </div>
  );
}
