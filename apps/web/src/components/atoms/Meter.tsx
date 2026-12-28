import { Meter as MeterPart, MeterIndicator, MeterTrack } from "@ui-sdk/react/meter";
import { cn } from "@/lib/cn";
import { BAR, BAR_FILL, BAR_SIZES, BAR_TONES } from "./bar-look";

export function Meter({ value, max = 100, label, valueText, tone = "plain", size = "thin", className }: {
  value: number;
  max?: number;
  label: string;
  valueText?: string;
  tone?: keyof typeof BAR_TONES;
  size?: keyof typeof BAR_SIZES;
  className?: string;
}) {
  return (
    <MeterPart
      value={value}
      max={max}
      aria-label={label}
      getValueLabel={valueText === undefined ? undefined : () => valueText}
      className={cn(BAR, BAR_SIZES[size], className)}
    >
      <MeterTrack className="block h-full">
        <MeterIndicator className={cn(BAR_FILL, BAR_TONES[tone])} />
      </MeterTrack>
    </MeterPart>
  );
}
