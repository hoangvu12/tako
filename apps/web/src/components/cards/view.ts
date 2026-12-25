import type { ReactNode } from "react";
import type { CardKind } from "../../../../../packages/shared/cards/card";
import type { CardOf } from "../../../../../packages/shared/cards";

export interface CardItem {
  id: string;
  name: string;
  url?: string;
}

export interface CardProps<Kind extends CardKind> {
  card: CardOf<Kind>;
  openItem(item: CardItem): boolean;
  sendAsPerson(text: string): void;
}

export interface DetailProps<Kind extends CardKind> {
  card: CardOf<Kind>;
  itemId: string;
  sendAsPerson(text: string): void;
}

export interface CardView<Kind extends CardKind> {
  Card(props: CardProps<Kind>): ReactNode;
  Detail(props: DetailProps<Kind>): ReactNode;
}

export type CardSize<Kind extends CardKind> = (card: CardOf<Kind>) => { width: number | "100%"; height: number };
