import { CARD_KINDS, isCardKind, type CardKind } from "../../../packages/shared/cards/card.ts";
import type { CardOf, ChatCard } from "../../../packages/shared/cards/index.ts";
import { cars } from "../../../packages/shared/cards/cars.ts";
import { events } from "../../../packages/shared/cards/events.ts";
import { flights } from "../../../packages/shared/cards/flights.ts";
import { hotels } from "../../../packages/shared/cards/hotels.ts";
import { linksMaker } from "./links.ts";
import { cardGivenByBot, type CardMaker, type MadeCard } from "./maker.ts";
import { placesMaker } from "./places.ts";
import { shoppingMaker } from "./shopping.ts";
import { weatherMaker } from "./weather.ts";
import { xMaker } from "./x.ts";

const MAKERS: { [Kind in CardKind]: CardMaker<CardOf<Kind>> } = {
  links: linksMaker,
  x: xMaker,
  shopping: shoppingMaker,
  places: placesMaker,
  hotels: cardGivenByBot(hotels),
  flights: cardGivenByBot(flights),
  cars: cardGivenByBot(cars),
  weather: weatherMaker,
  events: cardGivenByBot(events),
};

export async function makeCard({ kind, fields, ...beside }: Record<string, unknown>): Promise<MadeCard<ChatCard>> {
  if (!isCardKind(kind)) return { ok: false, error: `kind: must be one of ${CARD_KINDS.join(", ")}.` };
  const [stray] = Object.keys(beside);
  const made = await MAKERS[kind](stray === undefined ? fields : undefined);
  return made.ok || stray === undefined ? made : { ok: false, error: `"${stray}" does not belong beside kind and fields. What the kind takes goes inside fields. ${made.error}` };
}
