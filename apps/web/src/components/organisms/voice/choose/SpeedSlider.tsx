import { CALL_BAR_SPEEDS } from "../../../../../../../packages/shared/voice-chat";
import type { SpeedChoice } from "../../../../../../../packages/shared/voice-services";
import { cn } from "@/lib/cn";
import { StopSlider } from "@/components/atoms/StopSlider";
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
  widestLabels: readonly string[];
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
      speedAt: cents, label: (position) => speedLabel(cents(position)), widestLabels: [speedLabel(max - step)],
    };
  }
  const stops = choice.kind === "stops" ? choice.stops : WORDS;
  const label = (position: number) => speedLabel(choice.kind === "words" ? WORD_NAMES[position]! : stops[position]!);
  return {
    minPosition: 0, maxPosition: stops.length - 1, positionStep: 1, position: nearest(stops, speed), dots: stops.map((_, index) => index),
    speedAt: (position) => stops[position]!,
    label, widestLabels: stops.map((_, index) => label(index)),
  };
}

export function SpeedSlider({ choice, speed, color, label, onChange, className }: {
  choice: SpeedChoice;
  speed: number;
  color: string;
  label: string;
  onChange: (speed: number) => void;
  className?: string;
}) {
  const scale = speedScale(choice, speed);
  return (
    <div data-speed-slider="" className={cn("grid grid-cols-[minmax(0,1fr)_minmax(52px,max-content)] items-center gap-x-2.5 text-[13px] leading-[18px]", className)}>
      <StopSlider min={scale.minPosition} max={scale.maxPosition} step={scale.positionStep} value={scale.position} dots={scale.dots} color={color}
        label={label} valueText={scale.label(scale.position)} onChange={(position) => onChange(scale.speedAt(position))} />
      <span data-speed-value="" className="grid justify-items-end whitespace-nowrap tabular-nums text-ink">
        {scale.widestLabels.map((widest) => <span key={widest} aria-hidden="true" className="invisible col-start-1 row-start-1">{widest}</span>)}
        <span className="col-start-1 row-start-1">{scale.label(scale.position)}</span>
      </span>
    </div>
  );
}
