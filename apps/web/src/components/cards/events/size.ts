import type { CardSize } from "../view";

export const size: CardSize<"events"> = (_card, room) => ({ width: room, height: 280 });
