import { notYet, type CardBase } from "./card.ts";

export type PlacesCard = CardBase<"places">;

export const places = notYet<PlacesCard>("places");
