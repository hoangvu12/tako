import { useEffect, useEffectEvent, useState, type RefObject } from "react";
import { ANY_DIALOG } from "@/lib/dialogs";

const FOCUSABLE = "button:not([disabled]), input:not([disabled], [tabindex='-1']), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])";

const focusedElement = () => (document.activeElement instanceof HTMLElement ? document.activeElement : null);

export function ComputerViewerKeys({ box, onExit }: { box: RefObject<HTMLDivElement | null>; onExit: () => void }) {
  const [opener] = useState(focusedElement);
  const exit = useEffectEvent(onExit);

  useEffect(() => {
    const root = box.current;
    if (!root) return;
    if (!root.contains(document.activeElement)) root.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" && event.key !== "Tab") return;
      const nearest = event.target instanceof Element ? event.target.closest(ANY_DIALOG) : null;
      if (nearest && nearest !== root) return;
      if (event.key === "Escape") {
        if (event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        exit();
        return;
      }
      const controls = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((element) => !element.matches(":disabled") && element.getClientRects().length > 0);
      const [head, tail] = [controls[0], controls.at(-1)];
      const focused = document.activeElement;
      if (!head || !tail) { event.preventDefault(); root.focus(); return; }
      if (!root.contains(focused)) { event.preventDefault(); (event.shiftKey ? tail : head).focus(); return; }
      if (event.shiftKey && (focused === head || focused === root)) { event.preventDefault(); tail.focus(); }
      else if (!event.shiftKey && focused === tail) { event.preventDefault(); head.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (!opener?.isConnected) return;
      opener.focus({ preventScroll: true });
      if (document.activeElement !== opener) opener.closest<HTMLElement>('[aria-modal="true"]')?.focus({ preventScroll: true });
    };
  }, [box, opener]);

  return null;
}
