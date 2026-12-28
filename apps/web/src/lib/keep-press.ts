import type { PointerEvent } from "react";

/** A browser sends no click to a button that moved between the press and the release, unless it captured the pointer. */
export const keepPress = (event: PointerEvent<HTMLButtonElement>): void => event.currentTarget.setPointerCapture(event.pointerId);
