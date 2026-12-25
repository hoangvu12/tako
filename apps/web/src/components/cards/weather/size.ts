import type { CardSize } from "../view";

export const size: CardSize<"weather"> = (_card, room) => ({ width: Math.min(room, 560), height: 180 });
