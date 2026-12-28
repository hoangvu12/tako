import { useId, useRef, useState, type ComponentProps, type KeyboardEvent, type RefObject } from "react";
import { useCloseWhenOff } from "@/components/atoms/off";
import { typesWithoutOnScreenKeyboard } from "@/lib/on-screen-keyboard";
import { phoneApp } from "@/lib/store-app";
import { useMediaQuery } from "@/lib/use-media-query";
import { Dialog } from "./Dialog";
import { Popover } from "./Popover";
import { NARROW_WINDOW, WindowPresence } from "./Window";

export const useOpensAsDrawer = () => useMediaQuery(NARROW_WINDOW) || phoneApp();

export function usePicker({ onOpen, button }: { onOpen?: () => void; button?: RefObject<HTMLButtonElement | null> } = {}) {
  const [open, setOpen] = useState(false);
  const ownButton = useRef<HTMLButtonElement>(null);
  const ref = button ?? ownButton;
  const id = useId();
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) ref.current?.focus({ preventScroll: true });
  };
  useCloseWhenOff(open, close);
  const show = () => {
    onOpen?.();
    setOpen(true);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const closes = event.key === "Escape" && open, opens = (event.key === "ArrowDown" || event.key === "ArrowUp") && !open && event.currentTarget.getAttribute("aria-disabled") !== "true";
    if (!closes && !opens) return;
    event.preventDefault();
    event.stopPropagation();
    if (closes) close(false);
    else show();
  };
  return {
    open, id, close,
    button: {
      ref, onKeyDown, onClick: () => (open ? close(false) : show()),
      "aria-haspopup": "dialog", "aria-expanded": open, "aria-controls": open ? id : undefined, "aria-owns": open ? id : undefined,
    } as const,
    frame: { open, id, anchor: ref, onClose: close },
  };
}

export type PickerButton = ReturnType<typeof usePicker>["button"];

type PickerFrameProps = Omit<ComponentProps<typeof Popover>, "onMouseDown" | "role" | "id" | "initialFocus"> & { id: string; initialFocus: string; hugsItsContent?: boolean };

export function PickerFrame({ hugsItsContent = false, ...props }: PickerFrameProps) {
  const isDrawer = useOpensAsDrawer();
  if (!isDrawer) return <Popover {...props} />;
  const { open, onClose, label, sheet, id, onKeyDown, children, anchor: _anchor, side: _side, align: _align, initialFocus, onPointerMove: _onPointerMove, style: _style, className: _className, ...hooks } = props;
  const startsAt = () => (typesWithoutOnScreenKeyboard() ? document.getElementById(id)?.querySelector<HTMLElement>(initialFocus) : null);
  return (
    <WindowPresence>
      {open && (
        <Dialog key="picker" {...(!hugsItsContent && { size: "page", fills: true })} title={label} initialFocus={startsAt} onClose={() => onClose(false)}>
          <div {...hooks} ref={sheet} id={id} onKeyDown={onKeyDown} className={hugsItsContent ? "rounded-[16px] bg-menu px-2 pb-3 pt-1" : "flex min-h-0 flex-1 flex-col"}>{children}</div>
        </Dialog>
      )}
    </WindowPresence>
  );
}
