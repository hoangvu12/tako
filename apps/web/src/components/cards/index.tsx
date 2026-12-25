import type { CardKind } from "../../../../../packages/shared/cards/card";
import type { ChatCard } from "../../../../../packages/shared/cards";
import { lazyScreen, type LazyScreen } from "../lazy-screen";
import { size as carsSize } from "./cars/size";
import { size as diningSize } from "./dining/size";
import { size as eventsSize } from "./events/size";
import { size as flightsSize } from "./flights/size";
import { size as hotelsSize } from "./hotels/size";
import { size as linksSize } from "./links/size";
import { size as placesSize } from "./places/size";
import { size as shoppingSize } from "./shopping/size";
import { size as weatherSize } from "./weather/size";
import { size as xSize } from "./x/size";
import type { CardProps, CardSize, CardView, DetailProps } from "./view";

interface LoadedView<Kind extends CardKind> {
  Card: LazyScreen<CardProps<Kind>>;
  Detail: LazyScreen<DetailProps<Kind>>;
}

function loaded<Kind extends CardKind>(kind: Kind, size: CardSize<Kind>, load: () => Promise<CardView<Kind>>): LoadedView<Kind> {
  return {
    Card: lazyScreen<CardProps<Kind>>(`${kind} card`, async () => (await load()).Card, ({ card }) => {
      const { width, height } = size(card);
      return <div aria-hidden="true" className="w-full" style={{ maxWidth: width, height }} />;
    }),
    Detail: lazyScreen<DetailProps<Kind>>(`${kind} detail`, async () => (await load()).Detail),
  };
}

const VIEWS: { [Kind in CardKind]: LoadedView<Kind> } = {
  links: loaded("links", linksSize, () => import("./links")),
  x: loaded("x", xSize, () => import("./x")),
  shopping: loaded("shopping", shoppingSize, () => import("./shopping")),
  places: loaded("places", placesSize, () => import("./places")),
  dining: loaded("dining", diningSize, () => import("./dining")),
  hotels: loaded("hotels", hotelsSize, () => import("./hotels")),
  flights: loaded("flights", flightsSize, () => import("./flights")),
  cars: loaded("cars", carsSize, () => import("./cars")),
  weather: loaded("weather", weatherSize, () => import("./weather")),
  events: loaded("events", eventsSize, () => import("./events")),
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
