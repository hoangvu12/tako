import { notYet, type CardBase } from "./card.ts";

export type XCard = CardBase<"x">;

export const x = notYet<XCard>("x");
