import type { CardKind } from "../../../../../packages/shared/cards/card";
import type { ChatCard } from "../../../../../packages/shared/cards";
import { lazyScreen, type LazyScreen } from "../lazy-screen";
import { height as carsHeight } from "./cars/height";
import { height as diningHeight } from "./dining/height";
import { height as eventsHeight } from "./events/height";
import { height as flightsHeight } from "./flights/height";
import { height as hotelsHeight } from "./hotels/height";
import { height as linksHeight } from "./links/height";
import { height as placesHeight } from "./places/height";
import { height as shoppingHeight } from "./shopping/height";
import { height as weatherHeight } from "./weather/height";
import { height as xHeight } from "./x/height";
import type { CardHeight, CardProps, CardView, DetailProps } from "./view";

interface LoadedView<Kind extends CardKind> {
  Card: LazyScreen<CardProps<Kind>>;
  Detail: LazyScreen<DetailProps<Kind>>;
}

function loaded<Kind extends CardKind>(kind: Kind, height: CardHeight<Kind>, load: () => Promise<CardView<Kind>>): LoadedView<Kind> {
  return {
    Card: lazyScreen<CardProps<Kind>>(`${kind} card`, async () => (await load()).Card, ({ card }) => <div aria-hidden="true" style={{ height: height(card) }} />),
    Detail: lazyScreen<DetailProps<Kind>>(`${kind} detail`, async () => (await load()).Detail),
  };
}

const VIEWS: { [Kind in CardKind]: LoadedView<Kind> } = {
  links: loaded("links", linksHeight, () => import("./links")),
  x: loaded("x", xHeight, () => import("./x")),
  shopping: loaded("shopping", shoppingHeight, () => import("./shopping")),
  places: loaded("places", placesHeight, () => import("./places")),
  dining: loaded("dining", diningHeight, () => import("./dining")),
  hotels: loaded("hotels", hotelsHeight, () => import("./hotels")),
  flights: loaded("flights", flightsHeight, () => import("./flights")),
  cars: loaded("cars", carsHeight, () => import("./cars")),
  weather: loaded("weather", weatherHeight, () => import("./weather")),
  events: loaded("events", eventsHeight, () => import("./events")),
};

const viewOf = (card: ChatCard) => VIEWS[card.kind] as unknown as LoadedView<CardKind>;

export function ChatCardView(props: CardProps<CardKind>) {
  const { Card } = viewOf(props.card);
  return <Card {...props} />;
}

export function ChatCardDetail(props: DetailProps<CardKind>) {
  const { Detail } = viewOf(props.card);
  return <Detail {...props} />;
}
