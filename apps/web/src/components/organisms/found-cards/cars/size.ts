import { t } from "@/lib/i18n";
import type { Car } from "../../../../../../../packages/shared/cards/cars";
import { layoutByCount, ordinaryWidth, PAIR_GAP, pairColumn, type CountLayout } from "@/components/organisms/found-cards/frame/layout";
import { siteOf } from "../../../../../../../packages/shared/cards/card";
import { PHOTO_ROWS } from "@/components/organisms/found-cards/places/photo-rows";
import { ACTION_ROW } from "@/components/organisms/found-cards/frame/action-row";
import { ITEM_ROW, itemRowPhoto } from "@/components/organisms/found-cards/travel/rows";
import { shortMoney } from "@/components/organisms/found-cards/travel/money";
import { arePricesOld, REFRESH_ROOM } from "@/components/organisms/found-cards/travel/prices";
import type { CardLayout, CardSize } from "@/components/organisms/found-cards/view";

export interface CarsLayout extends CardLayout {
  form: CountLayout | "row" | "counters";
  tile: number;
  photo: number;
  body: number;
  companyShown: boolean;
  pricesOld: boolean;
}

const SINGLE = 280;
const STRIP_TILE = 200;
const BOX = 560;
const PHOTO_PER_WIDTH = { single: 210 / 280, pair: 120 / 156, strip: 150 / 200 };
const BODY = { withCompany: 115, bare: 85 };
export const GAP = PAIR_GAP;
export const ROWS = { width: 440, top: 4, row: 64, more: 52, folded: 5 };

export const companyOf = ({ company, url }: Car): string => company ?? siteOf(url);

export function priceText({ perDay, total }: Car): string | undefined {
  if (perDay) return t("cards.cars.perDay", { price: shortMoney(perDay) });
  return total && t("cards.cars.total", { price: shortMoney(total) });
}

export const size: CardSize<"cars", CarsLayout> = (card, room) => {
  const most = ordinaryWidth(room);
  const none = { tile: 0, photo: 0, body: 0, companyShown: false, pricesOld: false };
  if ("counters" in card) return { ...none, form: "counters", width: Math.min(BOX, most), height: 2 * PHOTO_ROWS.edge + card.counters.length * PHOTO_ROWS.row };
  const pricesOld = arePricesOld(card.cars.flatMap(({ perDay, total, dueAtCounter }) => [perDay, total, dueAtCounter]));
  if (card.compact) {
    const width = Math.min(BOX, most);
    return { ...none, form: "row", photo: itemRowPhoto(width), pricesOld, width, height: ITEM_ROW.height };
  }
  const form = layoutByCount(card.cars.length);
  const below = pricesOld ? REFRESH_ROOM : 0;
  const companyShown = form === "single" || new Set(card.cars.map(companyOf)).size > 1;
  if (form === "rows") return { ...none, form, companyShown, pricesOld, width: Math.min(ROWS.width, most), height: ROWS.top + ROWS.folded * ROWS.row + ROWS.more + below };
  const tile = form === "single" ? Math.min(SINGLE, most) : form === "pair" ? pairColumn(most) : Math.min(STRIP_TILE, room);
  const photo = Math.round(tile * PHOTO_PER_WIDTH[form]);
  const body = companyShown ? BODY.withCompany : BODY.bare;
  const layout = { form, tile, photo, body, companyShown, pricesOld };
  if (form === "single") return { ...layout, width: tile, height: photo + body + ACTION_ROW + below };
  return { ...layout, width: form === "pair" ? 2 * tile + GAP : room, height: photo + body + below };
};
