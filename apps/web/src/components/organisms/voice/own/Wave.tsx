import { cn } from "@/lib/cn";

const QUIETEST_PX = 3;
const SIZES = { large: { bars: 56, tall: "h-12", loudestPx: 44 }, small: { bars: 22, tall: "h-7", loudestPx: 24 }, part: { bars: 56, tall: "h-12", loudestPx: 36 }, card: { bars: 56, tall: "h-7", loudestPx: 24 }, "narrow-card": { bars: 34, tall: "h-7", loudestPx: 24 } } as const;

const MOMENTS_IN_A_LIVE_BAR = 2;

export function LiveWave({ moments, size = "large" }: { moments: readonly number[]; size?: "large" | "card" | "narrow-card" }) {
  const across = SIZES[size].bars * MOMENTS_IN_A_LIVE_BAR, goneBars = Math.max(0, Math.floor((moments.length - across) / MOMENTS_IN_A_LIVE_BAR));
  return <Wave levels={moments.slice(goneBars * MOMENTS_IN_A_LIVE_BAR)} across={across} size={size} />;
}

export function Wave({ levels, across = levels.length, size = "large", from = 0, to = 1 }: { levels: readonly number[]; across?: number; size?: keyof typeof SIZES; from?: number; to?: number }) {
  const { bars, tall, loudestPx } = SIZES[size];
  return (
    <span aria-hidden="true" data-voice-wave="" className={cn("flex w-full items-center justify-between", tall)}>
      {Array.from({ length: bars }, (_, at) => {
        const middle = (at + 0.5) / bars, level = levels[Math.floor(((2 * at + 1) * across) / (2 * bars))], isLit = level !== undefined && middle >= from && middle < to;
        return <span key={at} className={cn("w-[3px] shrink-0 rounded-full bg-ink", isLit ? "opacity-70" : "opacity-25")} style={{ height: QUIETEST_PX + (level ?? 0) * (loudestPx - QUIETEST_PX) }} />;
      })}
    </span>
  );
}
