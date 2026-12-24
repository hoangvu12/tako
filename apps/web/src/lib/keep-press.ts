import type { PointerEvent } from "react";

/** A browser sends the click to whatever was under both the press and the release, so a button that moved in between
 * gets none, unless it captured the pointer. */
export const keepPress = (event: PointerEvent<HTMLButtonElement>): void => event.currentTarget.setPointerCapture(event.pointerId);
