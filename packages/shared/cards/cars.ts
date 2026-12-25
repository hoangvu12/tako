import { notYet, type CardBase } from "./card.ts";

export type CarsCard = CardBase<"cars">;

export const cars = notYet<CarsCard>("cars");
