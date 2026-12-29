import { useLayoutEffect, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import { Popover as PopoverRoot, PopoverContent } from "@ui-sdk/react/popover";
import { useCloseWhenOff } from "@/components/atoms/off";
import { cn } from "@/lib/cn";
import { keepEscapeInside, POPUP_EDGE, POPUP_GAP, useClosesOnBack, usePopupHome } from "./popup";

type Kept = Pick<ComponentProps<typeof PopoverContent>, "id" | "className" | "style" | "onKeyDown" | "onMouseDown" | "onPointerMove" | "side" | "align" | "initialFocus" | "role">;

type PopoverProps = Kept & {
  open: boolean;
  onClose: (refocus: boolean) => void;
  anchor: RefObject<Element | null>;
  alsoInside?: RefObject<HTMLElement | null>;
  label: string;
  sheet?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
  [hook: `data-${string}`]: string | undefined;
};

export function Popover(props: PopoverProps) {
  const [isNeeded, setNeeded] = useState(props.open);
  if (props.open && !isNeeded) setNeeded(true);
  return isNeeded ? <OpenablePopover {...props} /> : null;
}

function OpenablePopover({ open, onClose, anchor, alsoInside, label, sheet, side = "bottom", align = "end", role, className, initialFocus, onKeyDown, children, ...rest }: PopoverProps) {
  const [isBuilt, setBuilt] = useState(false);
  useLayoutEffect(() => setBuilt(true), []);
  useCloseWhenOff(open, onClose);
  useClosesOnBack(open, () => onClose(true));
  const home = usePopupHome();
  const isInside = (target: EventTarget | null | undefined) => target instanceof Node && [anchor.current, alsoInside?.current].some((element) => element?.contains(target));
  return (
    <PopoverRoot
      open={open && isBuilt}
      onOpenChange={(next, details) => {
        if (next) return;
        const byKey = details.reason === "escape-key";
        if (!byKey && isInside(details.event?.target)) details.cancel();
        else onClose(byKey);
      }}
    >
      <PopoverContent
        {...rest}
        render={role && <div role={role} />}
        ref={sheet}
        initialFocus={initialFocus}
        finalFocus={initialFocus === "none" ? "none" : undefined}
        onKeyDown={(event) => { onKeyDown?.(event); keepEscapeInside(event); }}
        container={home}
        anchor={{ getBoundingClientRect: () => anchor.current?.getBoundingClientRect() ?? new DOMRect() }}
        aria-label={label}
        side={side}
        align={align}
        sideOffset={POPUP_GAP}
        collisionPadding={POPUP_EDGE}
        className={cn("tako-popup flex max-h-(--available-height) flex-col overflow-hidden", className)}
      >
        {children}
      </PopoverContent>
    </PopoverRoot>
  );
}
