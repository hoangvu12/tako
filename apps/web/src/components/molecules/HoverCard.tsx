import { useEffect, useId, useRef, useState, type HTMLAttributes, type ReactElement, type ReactNode, type RefObject } from "react";
import { Tooltip, TooltipContent } from "@ui-sdk/react/tooltip";
import { POPUP_EDGE, popupHome } from "./popup";

export const LONG_PRESS_MS = 500;
const GAP = 8;
const STRAYED_PX = 10;

export type HoverCardAnchor<Of extends HTMLElement = HTMLAnchorElement> = HTMLAttributes<Of> & { ref: RefObject<Of | null> };

function useLongPress(onHeld: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const isHeld = useRef(false);
  const letGo = () => {
    clearTimeout(timer.current);
    start.current = null;
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    isHeld,
    onPointerDown: (event: React.PointerEvent) => {
      if (event.pointerType !== "touch") return;
      letGo();
      isHeld.current = false;
      start.current = { x: event.clientX, y: event.clientY };
      timer.current = setTimeout(() => {
        isHeld.current = true;
        start.current = null;
        onHeld();
      }, LONG_PRESS_MS);
    },
    onPointerMove: (event: React.PointerEvent) => {
      if (start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > STRAYED_PX) letGo();
    },
    onPointerUp: letGo,
    onClick: (event: React.MouseEvent) => {
      if (isHeld.current) event.preventDefault();
      isHeld.current = false;
    },
  };
}

function AsFirstShown({ children }: { children: ReactNode }) {
  const [first] = useState(children);
  return first;
}

export function HoverCard<Of extends HTMLElement = HTMLAnchorElement>({ openAfterMs, closeAfterMs, isReady = true, readyWithinMs = 0, side = "top", isHeldBack = false, onComing, card, className, children, ...hooks }: {
  openAfterMs: number;
  closeAfterMs: number;
  isReady?: boolean;
  readyWithinMs?: number;
  side?: "top" | "left";
  isHeldBack?: boolean;
  onComing?: () => void;
  card: ReactNode;
  className?: string;
  children: (anchor: HoverCardAnchor<Of>) => ReactElement;
  [hook: `data-${string}`]: string | undefined;
}) {
  const id = useId();
  const anchor = useRef<Of>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [isOpen, setOpen] = useState(false);
  const [isInPage, setInPage] = useState(false);
  const [isWaitOver, setWaitOver] = useState(false);
  const isShown = isOpen && !isHeldBack && (isReady || isWaitOver);
  if (isShown && !isInPage) setInPage(true);
  const stayAsIs = () => clearTimeout(timer.current);
  const later = (open: boolean, ms: number) => {
    stayAsIs();
    timer.current = setTimeout(() => setOpen(open), ms);
  };
  const comesAfter = (ms: number) => {
    onComing?.();
    later(true, ms);
  };
  const closeNow = () => {
    stayAsIs();
    setOpen(false);
  };
  const longPress = useLongPress(() => setOpen(true));

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!isOpen || isReady) return;
    const wait = setTimeout(() => setWaitOver(true), readyWithinMs);
    return () => clearTimeout(wait);
  }, [isOpen, isReady, readyWithinMs]);
  useEffect(() => {
    if (!isShown) return;
    const close = () => {
      clearTimeout(timer.current);
      setOpen(false);
    };
    window.addEventListener("scroll", close, true);
    return () => window.removeEventListener("scroll", close, true);
  }, [isShown]);

  return (
    <>
      {children({
        ref: anchor,
        "aria-describedby": isShown ? id : undefined,
        onPointerEnter: (event) => { if (event.pointerType !== "touch") comesAfter(isInPage ? 0 : openAfterMs); },
        onPointerLeave: (event) => { if (event.pointerType !== "touch") later(false, closeAfterMs); },
        onFocus: (event) => { if (event.currentTarget.matches(":focus-visible")) comesAfter(0); },
        onBlur: closeNow,
        onKeyDown: (event) => {
          if (event.key !== "Escape" || !isOpen || isShown) return;
          event.stopPropagation();
          closeNow();
        },
        onPointerDown: (event) => {
          if (event.pointerType === "touch") onComing?.();
          longPress.onPointerDown(event);
        },
        onPointerMove: longPress.onPointerMove,
        onPointerUp: longPress.onPointerUp,
        onClick: longPress.onClick,
        onContextMenu: (event) => { if (longPress.isHeld.current || isShown) event.preventDefault(); },
      })}
      {isInPage && (
        <Tooltip
          open={isShown}
          onOpenChange={(open, details) => {
            if (open) return;
            const { reason, event } = details;
            if (event?.target instanceof Node && anchor.current?.contains(event.target) && reason === "outside-press") return details.cancel();
            if (reason === "escape-key") event?.stopPropagation();
            closeNow();
          }}
          onOpenChangeComplete={(open) => {
            if (open) return;
            setInPage(false);
            setWaitOver(false);
          }}
        >
          <TooltipContent
            {...hooks}
            id={id}
            container={popupHome()}
            anchor={{ getBoundingClientRect: () => anchor.current?.getClientRects()[0] ?? new DOMRect() }}
            side={side}
            sideOffset={GAP}
            collisionPadding={POPUP_EDGE}
            onPointerEnter={stayAsIs}
            onPointerLeave={() => later(false, closeAfterMs)}
            className={className}
          >
            <AsFirstShown>{card}</AsFirstShown>
          </TooltipContent>
        </Tooltip>
      )}
    </>
  );
}
