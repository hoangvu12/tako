import { notYet, type CardBase } from "./card.ts";

export type EventsCard = CardBase<"events">;

export const events = notYet<EventsCard>("events");
