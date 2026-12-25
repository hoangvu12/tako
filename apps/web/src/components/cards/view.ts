import type { ReactNode } from "react";
import type { CardKind } from "../../../../../packages/shared/cards/card";
import type { CardOf } from "../../../../../packages/shared/cards";

/** One thing on a card that has a detail page. */
export interface CardItem {
  /** Unique within the card and the same after a restart. */
  id: string;
  /** The detail tab's title. */
  name: string;
  /** Opened instead of the detail tab where there is no right side (a phone). */
  url: string;
}

export interface CardProps<Kind extends CardKind> {
  card: CardOf<Kind>;
  openItem(item: CardItem): void;
  /** Sends the bot a chat message as the person. */
  ask(text: string): void;
}

export interface DetailProps<Kind extends CardKind> {
  card: CardOf<Kind>;
  itemId: string;
  ask(text: string): void;
}

/** What a kind's own folder exports, loaded when its first card shows. */
export interface CardView<Kind extends CardKind> {
  Card(props: CardProps<Kind>): ReactNode;
  Detail(props: DetailProps<Kind>): ReactNode;
}

/** The room a card takes once drawn, worked out from its data and kept free while its code loads. The drawn card has
 * exactly this height; `width` is the widest it gets, "100%" for the whole chat column. Exported from the kind's own
 * size.ts. */
export type CardSize<Kind extends CardKind> = (card: CardOf<Kind>) => { width: number | "100%"; height: number };
