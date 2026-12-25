import { memo, type ReactNode } from "react";
import type { CardKind } from "../../../../../packages/shared/cards/card";
import type { ChatCard } from "../../../../../packages/shared/cards";
import { lazyScreen } from "../lazy-screen";
import { size as carsSize } from "./cars/size";
import { size as eventsSize } from "./events/size";
import { size as flightsSize } from "./flights/size";
import { size as hotelsSize } from "./hotels/size";
import { size as linksSize } from "./links/size";
import { size as placesSize } from "./places/size";
import { size as shoppingSize } from "./shopping/size";
import { size as weatherSize } from "./weather/size";
import { size as xSize } from "./x/size";
import { SizedCard } from "./SizedCard";
import type { CardLayout, CardProps, CardSize, CardView, ChatCardProps, DetailProps } from "./view";

interface LoadedView<Kind extends CardKind> {
  Card(props: ChatCardProps<Kind>): ReactNode;
  Detail(props: DetailProps<Kind>): ReactNode;
}

function loaded<Kind extends CardKind, Layout extends CardLayout>(kind: Kind, size: CardSize<Kind, Layout>, load: () => Promise<CardView<Kind, Layout>>): LoadedView<Kind> {
  const Card = lazyScreen<CardProps<Kind, Layout>>(`${kind} card`, async () => (await load()).Card);
  return {
    Card: (props) => <SizedCard props={props} size={size} Card={Card} />,
    Detail: lazyScreen<DetailProps<Kind>>(`${kind} detail`, async () => (await load()).Detail),
  };
}

const VIEWS: { [Kind in CardKind]: LoadedView<Kind> } = {
  links: loaded("links", linksSize, () => import("./links")),
  x: loaded("x", xSize, () => import("./x")),
  shopping: loaded("shopping", shoppingSize, () => import("./shopping")),
  places: loaded("places", placesSize, () => import("./places")),
  hotels: loaded("hotels", hotelsSize, () => import("./hotels")),
  flights: loaded("flights", flightsSize, () => import("./flights")),
  cars: loaded("cars", carsSize, () => import("./cars")),
  weather: loaded("weather", weatherSize, () => import("./weather")),
  events: loaded("events", eventsSize, () => import("./events")),
};

const viewOf = (card: ChatCard) => VIEWS[card.kind] as unknown as LoadedView<CardKind>;

export const ChatCardView = memo((props: ChatCardProps<CardKind>) => {
  const { Card } = viewOf(props.card);
  return <Card {...props} />;
});

export function ChatCardDetail(props: DetailProps<CardKind>) {
  const { Detail } = viewOf(props.card);
  return <Detail {...props} />;
}
