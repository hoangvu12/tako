import { notYet, type CardBase } from "./card.ts";

export type HotelsCard = CardBase<"hotels">;

export const hotels = notYet<HotelsCard>("hotels");
