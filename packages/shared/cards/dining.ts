import { notYet, type CardBase } from "./card.ts";

export type DiningCard = CardBase<"dining">;

export const dining = notYet<DiningCard>("dining");
