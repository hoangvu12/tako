import type { CardSize } from "../view";

export const size: CardSize<"places"> = (_card, room) => ({ width: room, height: 320 });
