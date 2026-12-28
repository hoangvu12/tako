import { t } from "@/lib/i18n";
import type { Hotel, HotelsCard } from "../../../../../../../packages/shared/cards/hotels";
import { ordinaryWidth, PAIR_GAP } from "@/components/organisms/found-cards/frame/layout";
import { ACTION_ROW } from "@/components/organisms/found-cards/frame/action-row";
import { ITEM_ROW, itemRowPhoto } from "@/components/organisms/found-cards/travel/rows";
import { shortMoney } from "@/components/organisms/found-cards/travel/money";
import { arePricesOld, REFRESH_ROOM } from "@/components/organisms/found-cards/travel/prices";
import type { CardLayout, CardSize } from "@/components/organisms/found-cards/view";

export interface HotelsLayout extends CardLayout {
  form: "grid" | "row";
  columns: number;
  tile: number;
  body: number;
  headed: boolean;
  placeHeads: boolean;
  mappable: boolean;
  bookable: boolean;
  pricesOld: boolean;
}

const WIDEST = 708;
const FOUR_ACROSS_FROM = 660;
const NARROW_TILE = 179;
const ROW = 560;
export const GAP = PAIR_GAP;
export const PHOTO = 126;
export const HEADER = { height: 24, gap: 4 };
const BODY = { withPlace: 118, bare: 88 };
export const SHOWN = 4;
export const MAP = { height: 440, tile: { width: 276, height: 84, share: 0.82 } };

export const priceText = ({ perNight, soldOut }: Hotel): string | undefined =>
  soldOut ? t("cards.hotels.notAvailable") : perNight && t("cards.hotels.perNight", { price: shortMoney(perNight) });

export const placeUnder = (hotel: Hotel, card: HotelsCard): string | undefined => hotel.place === card.place ? undefined : hotel.place;

export const hasStay = ({ checkIn, adults, children, rooms }: HotelsCard): boolean => [checkIn, adults, children, rooms].some((fact) => fact !== undefined);

export const size: CardSize<"hotels", HotelsLayout> = (card, room) => {
  const pricesOld = arePricesOld(card.hotels.flatMap(({ perNight, total }) => [perNight, total]));
  const none = { columns: 1, tile: 0, body: 0, headed: false, placeHeads: false, mappable: false, bookable: false };
  if (card.compact) {
    const width = Math.min(ROW, ordinaryWidth(room));
    return { ...none, form: "row", tile: itemRowPhoto(width), pricesOld, width, height: ITEM_ROW.height };
  }
  const fourAcross = room >= FOUR_ACROSS_FROM;
  const columns = fourAcross ? 4 : 2;
  const tile = fourAcross ? (Math.min(WIDEST, room) - 3 * GAP) / 4 : Math.max(0, Math.floor(Math.min(NARROW_TILE, (room - GAP) / 2)));
  const shown = card.hotels.slice(0, SHOWN);
  const rows = Math.ceil(shown.length / columns);
  const bookable = card.hotels.length === 1 && !card.hotels[0]!.soldOut;
  const body = shown.some((hotel) => placeUnder(hotel, card)) ? BODY.withPlace : BODY.bare;
  const placeHeads = fourAcross && card.place !== undefined;
  const mappable = card.hotels.some(({ position }) => position);
  const headed = placeHeads || hasStay(card) || card.hotels.length > SHOWN || mappable;
  return {
    form: "grid", columns, tile, body, headed, placeHeads, mappable, bookable, pricesOld,
    width: columns * tile + (columns - 1) * GAP,
    height: (headed ? HEADER.height + HEADER.gap : 0) + rows * (PHOTO + body + (bookable ? ACTION_ROW : 0)) + (rows - 1) * GAP + (pricesOld ? REFRESH_ROOM : 0),
  };
};
