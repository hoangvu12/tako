import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import type { Typeahead } from "@/lib/menu-keys";
import { pickerPlacement, type PickerPlacement } from "@/lib/picker-placement";
import { usePopoverDismiss } from "@/hooks/use-popover-dismiss";
import { useMenuMotion } from "@/components/molecules/MenuMotion";
import { modelMenuKey, modelMenuPointerMove } from "./model-menu-keys";

export const PICKER_WIDTH = 320;

export function usePickerKeys({ query, onQuery, close }: { query: string; onQuery: (query: string) => void; close: () => void }) {
  const typed = useRef<Typeahead | null>(null);
  return (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.defaultPrevented || !(event.target instanceof HTMLElement)) return;
    if (event.key !== "Escape") return modelMenuKey(event, { query, typed, close });
    event.preventDefault();
    event.stopPropagation();
    if (!query) return close();
    onQuery("");
    event.currentTarget.querySelector<HTMLElement>("[data-menu-search]")?.focus({ preventScroll: true });
  };
}

export function PickerPopover({ open, anchor, alsoInside, opensBelowFrom = Infinity, menuRef, id, label, query, onQuery, onClose, children }: {
  open: boolean;
  anchor: RefObject<HTMLElement | null>;
  alsoInside?: RefObject<HTMLElement | null>;
  opensBelowFrom?: number;
  menuRef: RefObject<HTMLDivElement | null>;
  id: string;
  label: string;
  query: string;
  onQuery: (query: string) => void;
  onClose: (refocus: boolean) => void;
  children: ReactNode;
}) {
  const motion = useMenuMotion(open);
  const [placement, setPlacement] = useState<PickerPlacement | null>(null);
  const focused = useRef(false);
  const inside = useRef({ contains: (target: unknown) => [anchor.current, alsoInside?.current, menuRef.current].some((node) => node?.contains(target as Node)) });
  usePopoverDismiss(open, inside, () => onClose(false));

  useLayoutEffect(() => {
    if (!open) {
      setPlacement(null);
      focused.current = false;
      return;
    }
    const place = (event?: Event) => {
      if (event?.type === "scroll" && event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      const at = anchor.current?.getBoundingClientRect();
      const menu = menuRef.current;
      if (!at || !menu) return;
      setPlacement((locked) => pickerPlacement(at, { width: PICKER_WIDTH, height: Math.min(menu.offsetHeight, opensBelowFrom) }, { width: window.innerWidth, height: window.innerHeight }, locked ?? undefined));
    };
    const settled = (event: Event) => {
      if (event.target instanceof Node && anchor.current && event.target.contains(anchor.current)) place();
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.addEventListener("animationend", settled, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("animationend", settled, true);
    };
  }, [open, anchor, menuRef, opensBelowFrom]);

  useEffect(() => {
    if (!open || !placement || focused.current) return;
    focused.current = true;
    const menu = menuRef.current;
    (menu?.querySelector<HTMLElement>("[data-menu-search]") ?? menu)?.focus({ preventScroll: true });
  }, [open, placement, menuRef]);

  const onKey = usePickerKeys({ query, onQuery, close: () => onClose(true) });

  if (!motion.shown || typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={menuRef}
      id={id}
      data-model-picker-content
      role="dialog"
      aria-label={label}
      aria-modal="false"
      tabIndex={-1}
      {...motion.exitProps}
      onKeyDown={onKey}
      onPointerMove={modelMenuPointerMove}
      style={{
        position: "fixed",
        left: placement?.left ?? 0,
        top: placement?.top,
        bottom: placement?.bottom,
        width: placement?.width ?? PICKER_WIDTH,
        maxHeight: placement?.maxHeight,
        transformOrigin: placement?.origin,
        visibility: placement ? undefined : "hidden",
      }}
      className={cn("menu-surface z-[80] flex h-[440px] flex-col overflow-hidden touch:h-[520px]", motion.className)}
    >
      {children}
    </div>,
    document.body,
  );
}
