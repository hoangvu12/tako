import { notYet, type CardBase } from "./card.ts";

export type WeatherCard = CardBase<"weather">;

export const weather = notYet<WeatherCard>("weather");
