import { Star } from "@/icons";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import type { Rating } from "../../../../../../packages/shared/cards/card";

export const STAR_SIZE = 12;
export const STAR_GAP = 3;
export const scoreText = (value: number): string => value.toFixed(1);
export const reviewsText = (count: number): string => count === 1 ? t("cards.reviews.one") : t("cards.reviews", { count: new Intl.NumberFormat(activeLocale()).format(count) });

export function Score({ rating: { value, count }, className }: { rating: Rating; className?: string }) {
  const spoken = t("cards.rating", { score: scoreText(value) });
  return (
    <span role="img" aria-label={count === undefined ? spoken : `${spoken}, ${reviewsText(count)}`} className={cn("inline-flex items-center gap-[3px] align-bottom", className)}>
      <Star size={STAR_SIZE} fill="currentColor" aria-hidden="true" />{scoreText(value)}
    </span>
  );
}
