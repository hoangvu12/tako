import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { phoneApp } from "@/lib/store-app";

/** A full-window overlay (a scrim and its dialog) drawn at the top of the page, in <body> (or .tako-mobile on phones), so
 * no stacking context it was opened from (the chat's composer dock, a card, Settings) can hold its scrim under the
 * toolbar, the chat's header or the sidebar footer. */
export function ModalLayer({ children }: { children: ReactNode }) {
  const root = phoneApp() ? (document.querySelector(".tako-mobile") ?? document.body) : document.body;
  return createPortal(children, root);
}
