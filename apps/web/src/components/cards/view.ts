import type { ReactNode } from "react";
import type { CardKind } from "../../../../../packages/shared/cards/card";
import type { CardOf } from "../../../../../packages/shared/cards";
import type { TakoColor } from "../../../../../packages/shared/wire";

export interface CardItem {
  id: string;
  name: string;
  url?: string;
}

export interface ChatCardProps<Kind extends CardKind> {
  card: CardOf<Kind>;
  /** False when nothing could open. */
  openItem(item: CardItem): boolean;
  /** Absent where the person cannot write. */
  sendAsPerson?(text: string): void;
  /** Absent where the card is not shown in a bot's chat. */
  botColor?: TakoColor;
}

/** In pixels. A kind may add what else it decided while measuring. */
export interface CardLayout {
  width: number;
  height: number;
}

export interface CardProps<Kind extends CardKind, Layout extends CardLayout = CardLayout> extends ChatCardProps<Kind> {
  layout: Layout;
  /** Unfolded, the card is as tall as what it draws. */
  unfolded: boolean;
  unfold(): void;
}

export interface DetailProps<Kind extends CardKind> {
  card: CardOf<Kind>;
  itemId: string;
  sendAsPerson?(text: string): void;
}

export interface CardView<Kind extends CardKind, Layout extends CardLayout = CardLayout> {
  Card(props: CardProps<Kind, Layout>): ReactNode;
  Detail(props: DetailProps<Kind>): ReactNode;
}

/** `room` is the width the chat has for the card, in pixels. Asked once per card and room. */
export type CardSize<Kind extends CardKind, Layout extends CardLayout = CardLayout> = (card: CardOf<Kind>, room: number) => Layout;
