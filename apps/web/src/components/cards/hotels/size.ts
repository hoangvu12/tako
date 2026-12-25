import type { CardSize } from "../view";

export const size: CardSize<"hotels"> = (_card, room) => ({ width: room, height: 320 });
