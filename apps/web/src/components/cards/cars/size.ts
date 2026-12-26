import type { CardSize } from "../view";

export const size: CardSize<"cars"> = (_card, room) => ({ width: room, height: 300 });
