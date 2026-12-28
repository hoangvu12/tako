import { useLayoutEffect, useRef, useState } from "react";
import { motionReduced } from "@/lib/ghost-exit";

/** The longest overlay exit in styles/overlays.css: a dialog's 150ms (a menu is gone after 50ms). */
export const MENU_MOTION_MS = 150;

export interface MenuMotion {
  shown: boolean;
  closing: boolean;
  className: string;
  exitProps: { inert?: boolean; "aria-hidden"?: boolean };
}

export function useMenuMotion(open: boolean): MenuMotion {
  const [mounted, setMounted] = useState(open);

  useLayoutEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    if (motionReduced()) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), MENU_MOTION_MS);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);

  const closing = !open && mounted;
  return {
    shown: open || mounted,
    closing,
    className: closing ? "animate-pop-out pointer-events-none" : "animate-pop-in",
    exitProps: closing ? { inert: true, "aria-hidden": true } : {},
  };
}

export function useRoomHeldFromFirstWait(shown: boolean, isWaiting: boolean): boolean {
  const [held, setHeld] = useState(false);
  const holds = shown && (held || isWaiting);
  if (holds !== held) setHeld(holds);
  return holds;
}

export function useHeldMenuMotion<T>(value: T | null): MenuMotion & { value: T | null } {
  const motion = useMenuMotion(value != null);
  const held = useRef<T | null>(value);
  if (value != null) held.current = value;
  return { ...motion, value: value ?? held.current };
}
