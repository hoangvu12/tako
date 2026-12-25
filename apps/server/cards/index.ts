import { CARD_KINDS, isCardKind, type CardKind } from "../../../packages/shared/cards/card.ts";
import type { CardOf, ChatCard } from "../../../packages/shared/cards/index.ts";
import { carsMaker } from "./cars.ts";
import { diningMaker } from "./dining.ts";
import { eventsMaker } from "./events.ts";
import { flightsMaker } from "./flights.ts";
import { hotelsMaker } from "./hotels.ts";
import { linksMaker } from "./links.ts";
import type { CardMaker, MadeCard } from "./maker.ts";
import { placesMaker } from "./places.ts";
import { shoppingMaker } from "./shopping.ts";
import { weatherMaker } from "./weather.ts";
import { xMaker } from "./x.ts";

const MAKERS: { [Kind in CardKind]: CardMaker<CardOf<Kind>> } = {
  links: linksMaker,
  x: xMaker,
  shopping: shoppingMaker,
  places: placesMaker,
  dining: diningMaker,
  hotels: hotelsMaker,
  flights: flightsMaker,
  cars: carsMaker,
  weather: weatherMaker,
  events: eventsMaker,
};

export async function makeCard(kind: unknown, fields: unknown): Promise<MadeCard<ChatCard>> {
  if (!isCardKind(kind)) return { ok: false, error: `kind: must be one of ${CARD_KINDS.join(", ")}.` };
  return MAKERS[kind](fields);
}
