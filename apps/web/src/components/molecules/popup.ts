import { createContext, useContext, useEffect, useEffectEvent, type KeyboardEvent } from "react";
import { bindPersistentLayer } from "@ui-sdk/core";
import { phoneApp } from "@/lib/store-app";
import { closesOnBack } from "@/mobile/back-layers";

export const popupHome = () => globalThis.document?.body;
export const PlaceInWindow = createContext<HTMLElement | null>(null);
export const usePopupHome = () => useContext(PlaceInWindow) ?? popupHome();
export const windowHome = () => globalThis.document?.querySelector<HTMLElement>(".tako-mobile") ?? popupHome();

export const POPUP_EDGE = 8;
export const POPUP_GAP = 6;

export const roomBelow = (anchor: Element) => window.innerHeight - anchor.getBoundingClientRect().bottom - POPUP_GAP - POPUP_EDGE;

export const keepEscapeInside = (event: KeyboardEvent) => {
  if (event.key === "Escape") event.stopPropagation();
};

export function staysAboveWindows(element: HTMLElement | null) {
  if (!element) return;
  element.showPopover();
  return bindPersistentLayer(element);
}

export function useClosesOnBack(open: boolean, close: () => void) {
  const goBack = useEffectEvent(close);
  useEffect(() => (open && phoneApp() ? closesOnBack(() => goBack()) : undefined), [open]);
}
