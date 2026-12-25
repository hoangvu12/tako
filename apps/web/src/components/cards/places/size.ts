import type { Place, PlacesCard } from "../../../../../../packages/shared/cards/places";
import { ordinaryWidth } from "../frame/layout";
import type { CardLayout, CardSize } from "../view";

export interface PlacesLayout extends CardLayout {
  form: "map" | "rows" | "strip";
  /** A tile on the map, or in the strip. */
  tile: number;
}

export const MAP = { width: 708, height: 440, tile: 288, tileHeight: 96, edge: 12, gap: 12 };
export const ROWS = { padding: 6, row: 96 };
export const STRIP = { tile: 200, photo: 126, tall: 244, short: 212, gap: 12 };
const ROWS_UP_TO = 3;

/** An address every place shares says nothing about any one of them. */
export const addressShown = ({ places }: PlacesCard): ((place: Place) => string | undefined) => {
  const shared = places.length > 1 && places.every(({ address }) => address === places[0]!.address);
  return ({ address }) => shared ? undefined : address;
};

export const size: CardSize<"places", PlacesLayout> = (card, room) => {
  const { places, list } = card;
  if (!list && places.some(({ position }) => position)) {
    const width = Math.min(MAP.width, room);
    return { form: "map", width, height: MAP.height, tile: Math.floor(Math.min(MAP.tile, width * 0.82 + MAP.edge)) };
  }
  if (places.length <= ROWS_UP_TO) return { form: "rows", tile: 0, width: ordinaryWidth(room), height: 2 * ROWS.padding + places.length * ROWS.row };
  return { form: "strip", tile: Math.min(STRIP.tile, room), width: room, height: places.some(addressShown(card)) ? STRIP.tall : STRIP.short };
};
