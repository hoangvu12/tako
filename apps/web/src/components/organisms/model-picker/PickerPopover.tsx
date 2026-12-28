import { useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import type { Typeahead } from "@/lib/menu-keys";
import { Popover } from "@/components/molecules/Popover";
import { modelMenuKey, modelMenuPointerMove } from "./model-menu-keys";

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

export function PickerPopover({ open, anchor, alsoInside, maxHeight, menuRef, id, label, query, onQuery, onClose, children }: {
  open: boolean;
  anchor: RefObject<HTMLElement | null>;
  alsoInside?: RefObject<HTMLElement | null>;
  maxHeight?: number;
  menuRef?: RefObject<HTMLDivElement | null>;
  id: string;
  label: string;
  query: string;
  onQuery: (query: string) => void;
  onClose: (refocus: boolean) => void;
  children: ReactNode;
}) {
  const onKeyDown = usePickerKeys({ query, onQuery, close: () => onClose(true) });
  return (
    <Popover
      open={open}
      onClose={onClose}
      anchor={anchor}
      alsoInside={alsoInside}
      label={label}
      sheet={menuRef}
      id={id}
      data-model-picker-content=""
      initialFocus="[data-menu-search]"
      onKeyDown={onKeyDown}
      onPointerMove={modelMenuPointerMove}
      style={{ maxHeight }}
      className="h-[440px] w-80 max-w-[calc(100vw-16px)] touch:h-[520px]"
    >
      {children}
    </Popover>
  );
}
