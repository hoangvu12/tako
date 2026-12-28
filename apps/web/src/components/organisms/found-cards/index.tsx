import { memo, type ReactNode } from "react";
import type { CardKind } from "../../../../../../packages/shared/cards/card";
import type { ChatCard } from "../../../../../../packages/shared/cards";
import { lazyScreen } from "@/components/organisms/app-frame/lazy-screen";
import { size as carsSize } from "@/components/organisms/found-cards/cars/size";
import { size as eventsSize } from "@/components/organisms/found-cards/events/size";
import { size as flightsSize } from "@/components/organisms/found-cards/flights/size";
import { size as hotelsSize } from "@/components/organisms/found-cards/hotels/size";
import { size as linksSize } from "@/components/organisms/found-cards/links/size";
import { size as placesSize } from "@/components/organisms/found-cards/places/size";
import { size as shoppingSize } from "@/components/organisms/found-cards/shopping/size";
import { size as weatherSize } from "@/components/organisms/found-cards/weather/size";
import { size as xSize } from "@/components/organisms/found-cards/x/size";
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
  links: loaded("links", linksSize, () => import("@/components/organisms/found-cards/links")),
  x: loaded("x", xSize, () => import("@/components/organisms/found-cards/x")),
  shopping: loaded("shopping", shoppingSize, () => import("@/components/organisms/found-cards/shopping")),
  places: loaded("places", placesSize, () => import("@/components/organisms/found-cards/places")),
  hotels: loaded("hotels", hotelsSize, () => import("@/components/organisms/found-cards/hotels")),
  flights: loaded("flights", flightsSize, () => import("@/components/organisms/found-cards/flights")),
  cars: loaded("cars", carsSize, () => import("@/components/organisms/found-cards/cars")),
  weather: loaded("weather", weatherSize, () => import("@/components/organisms/found-cards/weather")),
  events: loaded("events", eventsSize, () => import("@/components/organisms/found-cards/events")),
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
