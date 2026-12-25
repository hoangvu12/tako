import type { ChatCard } from "../../../../packages/shared/cards";
import { cars } from "./cars";
import { dining } from "./dining";
import { events } from "./events";
import { flights } from "./flights";
import { hotels } from "./hotels";
import { links } from "./links";
import { places } from "./places";
import { shopping } from "./shopping";
import { weather } from "./weather";
import { x } from "./x";

export const CARD_SAMPLES: { kind: string; cards: ChatCard[] }[] = [
  { kind: "links", cards: links },
  { kind: "x", cards: x },
  { kind: "shopping", cards: shopping },
  { kind: "places", cards: places },
  { kind: "dining", cards: dining },
  { kind: "hotels", cards: hotels },
  { kind: "flights", cards: flights },
  { kind: "cars", cards: cars },
  { kind: "weather", cards: weather },
  { kind: "events", cards: events },
].filter(({ cards }) => cards.length > 0);
