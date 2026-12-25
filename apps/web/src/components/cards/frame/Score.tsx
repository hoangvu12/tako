import { Star } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

export const STAR_SIZE = 12;
export const STAR_GAP = 3;
export const scoreText = (value: number): string => value.toFixed(1);

export function Score({ value, className }: { value: number; className?: string }) {
  return (
    <span role="img" aria-label={t("cards.rating", { score: scoreText(value) })} className={cn("inline-flex items-center gap-[3px] align-bottom", className)}>
      <Star size={STAR_SIZE} fill="currentColor" aria-hidden="true" />{scoreText(value)}
    </span>
  );
}
