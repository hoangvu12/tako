import { Progress as ProgressPart, ProgressIndicator, ProgressTrack } from "@ui-sdk/react/progress";
import { cn } from "@/lib/cn";
import { BAR, BAR_FILL, BAR_SIZES, BAR_TONES } from "./bar-look";

export function Progress({ value, max = 100, label, valueText, tone = "plain", size = "thin", className }: {
  value: number | "unknown";
  max?: number;
  label: string;
  valueText?: string;
  tone?: keyof typeof BAR_TONES;
  size?: keyof typeof BAR_SIZES;
  className?: string;
}) {
  return (
    <ProgressPart
      value={value === "unknown" ? null : value}
      max={max}
      aria-label={label}
      getValueLabel={valueText === undefined ? undefined : () => valueText}
      className={cn(BAR, BAR_SIZES[size], className)}
    >
      <ProgressTrack className="block h-full">
        <ProgressIndicator className={cn(BAR_FILL, BAR_TONES[tone], value === "unknown" && "w-2/5 animate-progress-unknown motion-reduce:translate-x-3/4 motion-reduce:animate-none")} />
      </ProgressTrack>
    </ProgressPart>
  );
}
