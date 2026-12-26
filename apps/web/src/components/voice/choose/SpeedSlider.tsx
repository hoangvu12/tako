import { CALL_BAR_SPEEDS } from "../../../../../../packages/shared/voice-chat";
import type { SpeedChoice } from "../../../../../../packages/shared/voice-services";
import { cn } from "@/lib/cn";
import { speedLabel } from "./services";

const WORDS = [Number(CALL_BAR_SPEEDS.slower), 1, Number(CALL_BAR_SPEEDS.faster)] as const;
const WORD_NAMES = ["slower", "normal", "faster"] as const;
const QUARTER = 0.25;
const END_ROOM = 0.1;

interface Scale {
  minPosition: number;
  maxPosition: number;
  positionStep: number;
  position: number;
  dots: readonly number[];
  speedAt(position: number): number;
  label(position: number): string;
}

const nearest = (values: readonly number[], speed: number): number =>
  values.reduce((best, value, index) => (Math.abs(value - speed) < Math.abs(values[best]! - speed) ? index : best), 0);

const cents = (speed: number): number => Math.round(speed * 100) / 100;

export function speedScale(choice: SpeedChoice, speed: number): Scale {
  if (choice.kind === "range") {
    const { min, max, step } = choice;
    const inner: number[] = [];
    for (let mark = Math.ceil(min / QUARTER) * QUARTER; mark < max; mark += QUARTER) if (mark - min >= END_ROOM && max - mark >= END_ROOM) inner.push(mark);
    return {
      minPosition: min, maxPosition: max, positionStep: step, position: Math.min(max, Math.max(min, speed)), dots: [min, ...inner, max],
      speedAt: cents, label: (position) => speedLabel(cents(position)),
    };
  }
  const stops = choice.kind === "stops" ? choice.stops : WORDS;
  return {
    minPosition: 0, maxPosition: stops.length - 1, positionStep: 1, position: nearest(stops, speed), dots: stops.map((_, index) => index),
    speedAt: (position) => stops[position]!,
    label: (position) => speedLabel(choice.kind === "words" ? WORD_NAMES[position]! : stops[position]!),
  };
}

const along = (share: number) => `calc(8px + ${share} * (100% - 16px))`;

export function SpeedSlider({ choice, speed, color, label, onChange, className }: {
  choice: SpeedChoice;
  speed: number;
  color: string;
  label: string;
  onChange: (speed: number) => void;
  className?: string;
}) {
  const scale = speedScale(choice, speed);
  const share = (position: number) => (scale.maxPosition === scale.minPosition ? 0 : (position - scale.minPosition) / (scale.maxPosition - scale.minPosition));
  const at = share(scale.position);
  return (
    <div data-speed-slider="" className={cn("grid grid-cols-[minmax(0,1fr)_52px] items-center gap-x-2.5 text-[13px] leading-[18px]", className)}>
      <div className="relative h-4 rounded-full bg-ink/5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus">
        <span aria-hidden="true" className="absolute inset-y-0 start-0 rounded-full"
          style={{ width: `calc(16px + ${at} * (100% - 16px))`, background: `color-mix(in srgb, ${color} 82%, #000)` }} />
        {scale.dots.filter((dot) => Math.abs(dot - scale.position) > scale.positionStep / 2).map((dot) => (
          <span key={dot} aria-hidden="true" data-speed-dot=""
            className={cn("absolute top-[6.25px] -ms-[1.75px] size-[3.5px] rounded-full", dot < scale.position ? "bg-black/28" : "bg-ink/55")}
            style={{ insetInlineStart: along(share(dot)) }} />
        ))}
        <span aria-hidden="true" data-speed-knob="" className="absolute top-px -ms-[7px] size-3.5 rounded-full bg-white" style={{ insetInlineStart: along(at) }} />
        <input
          type="range"
          aria-label={label}
          aria-valuetext={scale.label(scale.position)}
          min={scale.minPosition}
          max={scale.maxPosition}
          step={scale.positionStep}
          value={scale.position}
          onChange={(event) => onChange(scale.speedAt(Number(event.target.value)))}
          className="absolute inset-0 m-0 size-full cursor-pointer opacity-0"
        />
      </div>
      <span data-speed-value="" className="text-end tabular-nums text-ink">{scale.label(scale.position)}</span>
    </div>
  );
}
