import type { Source } from "../../../../../../../packages/shared/cards/card";

const OLD_AFTER_MS = 60 * 60 * 1000;

export const REFRESH_ROOM = 44;

export const arePricesOld = (prices: readonly ({ source: Source } | undefined)[]): boolean =>
  prices.some((price) => price !== undefined && Date.now() - price.source.readAt > OLD_AFTER_MS);
