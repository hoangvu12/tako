import type { ReactNode } from "react";
import type { CardKind } from "../../../../../../packages/shared/cards/card";
import type { CardOf } from "../../../../../../packages/shared/cards";
import type { TakoColor } from "../../../../../../packages/shared/wire";

export const ALL_ITEMS = "all";

export interface CardItem {
  id: string;
  name: string;
  url?: string;
}

export interface ChatCardProps<Kind extends CardKind> {
  card: CardOf<Kind>;
  openItem(item: CardItem): boolean;
  sendAsPerson?(text: string): void;
  botColor?: TakoColor;
  showsAll?: boolean;
}

export interface CardLayout {
  width: number;
  height: number;
}

export interface CardProps<Kind extends CardKind, Layout extends CardLayout = CardLayout> extends ChatCardProps<Kind> {
  layout: Layout;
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

export type CardSize<Kind extends CardKind, Layout extends CardLayout = CardLayout> = (card: CardOf<Kind>, room: number) => Layout;
