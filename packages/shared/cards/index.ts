import type { CardKind } from "./card.ts";
import type { CarsCard } from "./cars.ts";
import type { DiningCard } from "./dining.ts";
import type { EventsCard } from "./events.ts";
import type { FlightsCard } from "./flights.ts";
import type { HotelsCard } from "./hotels.ts";
import type { LinksCard } from "./links.ts";
import type { PlacesCard } from "./places.ts";
import type { ShoppingCard } from "./shopping.ts";
import type { WeatherCard } from "./weather.ts";
import type { XCard } from "./x.ts";

export type ChatCard = LinksCard | XCard | ShoppingCard | PlacesCard | DiningCard | HotelsCard | FlightsCard | CarsCard | WeatherCard | EventsCard;
export type CardOf<Kind extends CardKind> = Extract<ChatCard, { kind: Kind }>;

/** On a bot's line: what it found (show_cards), drawn as cards; the line's `text` says the same for everything else. */
export interface CardsField {
  cards?: ChatCard;
}
