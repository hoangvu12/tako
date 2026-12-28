import { Star } from "@/icons";
import { t } from "@/lib/i18n";
import type { Rating } from "../../../../../../../packages/shared/cards/card";
import { reviewsText, scoreText, STAR_SIZE } from "./rating";

export function Score({ rating: { value, count } }: { rating: Rating }) {
  const spoken = t("cards.rating", { score: scoreText(value) });
  return (
    <span role="img" aria-label={count === undefined ? spoken : `${spoken}, ${reviewsText(count)}`} className="inline-flex items-center gap-[3px] align-bottom">
      <Star size={STAR_SIZE} fill="currentColor" aria-hidden="true" />{scoreText(value)}
    </span>
  );
}
