import type { KeyboardEvent } from "react";

export const popupHome = (opener?: Element | null) => opener?.closest("[aria-modal=true]") ?? globalThis.document?.body;

export const POPUP_EDGE = 8;
export const POPUP_GAP = 6;

export const roomBelow = (anchor: Element) => window.innerHeight - anchor.getBoundingClientRect().bottom - POPUP_GAP - POPUP_EDGE;

export const keepEscapeInside = (event: KeyboardEvent) => {
  if (event.key === "Escape") event.stopPropagation();
};
