import { activeLocale, t } from "@/lib/i18n";

export const STAR_SIZE = 12;
export const STAR_GAP = 3;
export const scoreText = (value: number): string => value.toFixed(1);
export const reviewsText = (count: number): string => count === 1 ? t("cards.reviews.one") : t("cards.reviews", { count: new Intl.NumberFormat(activeLocale()).format(count) });
