import type { CardSize } from "../view";

export const size: CardSize<"x"> = (_card, room) => ({ width: Math.min(room, 560), height: 220 });
