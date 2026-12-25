import { notYet, type CardBase } from "./card.ts";

export type FlightsCard = CardBase<"flights">;

export const flights = notYet<FlightsCard>("flights");
