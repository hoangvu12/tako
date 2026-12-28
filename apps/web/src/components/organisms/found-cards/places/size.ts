import type { Place, PlacesCard } from "../../../../../../../packages/shared/cards/places";
import { ordinaryWidth } from "@/components/organisms/found-cards/frame/layout";
import { PHOTO_ROWS } from "./photo-rows";
import type { CardLayout, CardSize } from "@/components/organisms/found-cards/view";

export interface PlacesLayout extends CardLayout {
  form: "map" | "rows" | "strip";
  tileWidth: number;
}

export const MAP = { width: 708, height: 440, tile: { width: 288, height: 96 }, edge: 12 };
export const STRIP = { tile: 200, photo: 126, tall: 244, short: 212 };
const ROWS_UP_TO = 3;

export const addressShown = ({ places }: PlacesCard): ((place: Place) => string | undefined) => {
  const shared = places.length > 1 && places.every(({ address }) => address === places[0]!.address);
  return ({ address }) => shared ? undefined : address;
};

export const size: CardSize<"places", PlacesLayout> = (card, room) => {
  const { places, list } = card;
  if (!list && places.some(({ position }) => position)) {
    const width = Math.min(MAP.width, room);
    return { form: "map", width, height: MAP.height, tileWidth: Math.floor(Math.min(MAP.tile.width, width * 0.82 + MAP.edge)) };
  }
  if (places.length <= ROWS_UP_TO) return { form: "rows", tileWidth: 0, width: ordinaryWidth(room), height: 2 * PHOTO_ROWS.edge + places.length * PHOTO_ROWS.row };
  return { form: "strip", tileWidth: Math.min(STRIP.tile, room), width: room, height: places.some(addressShown(card)) ? STRIP.tall : STRIP.short };
};
