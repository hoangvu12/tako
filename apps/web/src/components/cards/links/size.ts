import type { CardSize } from "../view";

export const size: CardSize<"links"> = (_card, room) => ({ width: room, height: 200 });
