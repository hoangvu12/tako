import { createContext, memo, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import { AnimatePresence, usePresence } from "motion/react";
import { Dialog as WindowRoot, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { cn } from "@/lib/cn";
import { phoneApp } from "@/lib/store-app";
import { flushSystemControls, wakeSystemControls } from "@/lib/system-control";
import { haptic } from "@/mobile/haptics";
import { usePageStepsBack } from "@/mobile/page-behind";
import { hidePageFromReaders } from "./page-for-readers";
import { keepEscapeInside, useClosesOnBack, windowHome } from "./popup";
import { PopupsHere } from "./PopupsHere";

export { DialogTitle as WindowTitle };
export const WindowPresence = memo(function WindowPresence({ onExitComplete, children }: Pick<ComponentProps<typeof AnimatePresence>, "onExitComplete" | "children">) {
  return <AnimatePresence presenceAffectsLayout={false} onExitComplete={onExitComplete}>{children}</AnimatePresence>;
});
export const InDrawer = createContext(false);
export const NARROW_WINDOW = "(max-width: 639.98px)";
export const opensAsDrawer = () => phoneApp() || Boolean(globalThis.matchMedia?.(NARROW_WINDOW).matches);
export const WindowStylesAtStart = () => <WindowRoot open={false} presentation={opensAsDrawer() ? "sheet" : "dialog"} />;

const SIZES = {
  question: "max-w-[360px]",
  form: "max-w-[440px]",
  list: "max-w-[560px]",
  page: "max-w-[900px]",
  wide: "max-w-[1200px]",
  fit: "w-fit max-w-[min(1200px,calc(100%-32px))]",
  screen: "",
} as const;

export type WindowSize = keyof typeof SIZES;
const FULL_SIZES: ReadonlySet<WindowSize> = new Set(["page", "wide"]);

export interface WindowProps extends Pick<ComponentProps<typeof DialogContent>, "id" | "className" | "style" | "onKeyDown" | "onClickCapture" | "onPaste" | "onAnimationEnd" | "aria-label" | "aria-labelledby" | "aria-describedby" | "aria-busy"> {
  size: WindowSize;
  ref?: RefObject<HTMLDivElement | null>;
  role?: "dialog" | "alertdialog";
  dismissible?: boolean;
  closeOnOutsidePress?: boolean;
  onClose: () => void;
  onEscape?: () => void;
  entrance?: boolean;
  exit?: boolean | "by-content";
  initialFocus?: () => HTMLElement | null | undefined;
  children: ReactNode;
  [hook: `data-${string}`]: string | number | boolean | undefined;
}

function usePhoneControlsUnder(phone: boolean, isPresent: boolean) {
  useEffect(() => {
    if (!phone) return;
    wakeSystemControls();
    return () => { void flushSystemControls(); };
  }, [phone]);
  useEffect(() => {
    if (phone && !isPresent) wakeSystemControls();
  }, [phone, isPresent]);
}

function useKeepsFocusFromPage(sheet: RefObject<HTMLDivElement | null>, isPresent: boolean) {
  useLayoutEffect(() => {
    if (!isPresent) return;
    const takeBack = ({ target, relatedTarget: before }: FocusEvent) => {
      if (!(target instanceof Element) || target.closest(".ui-window, [popover]")) return;
      const place = before instanceof HTMLElement && sheet.current?.contains(before) ? before : sheet.current;
      place?.focus({ preventScroll: true });
    };
    document.addEventListener("focusin", takeBack);
    return () => document.removeEventListener("focusin", takeBack);
  }, [sheet, isPresent]);
}

function useRisesOnceDrawn(rises: boolean) {
  const [isUp, setIsUp] = useState(!rises);
  useLayoutEffect(() => setIsUp(true), []);
  return isUp;
}

function useDrawerTap(isDrawer: boolean, isPresent: boolean) {
  useEffect(() => { if (isDrawer) haptic("sheet"); }, [isDrawer, isPresent]);
}

function outOfItsMenu(element: Element | null): HTMLElement | undefined {
  const menu = element?.closest("[role=menu][id]");
  const menuButton = menu && document.querySelector(`[aria-controls="${menu.id}"]`);
  if (menuButton) return outOfItsMenu(menuButton);
  return element instanceof HTMLElement ? element : undefined;
}

export function Window({ size, ref, role = "dialog", dismissible = true, closeOnOutsidePress, onClose, onEscape, entrance = true, exit = true, initialFocus, className, onKeyDown, children, ...rest }: WindowProps) {
  const [isPresent, leave] = usePresence();
  const [opener] = useState(() => outOfItsMenu(document.activeElement));
  const ownRef = useRef<HTMLDivElement>(null);
  const sheet = ref ?? ownRef;
  const phone = phoneApp();
  const [isDrawer] = useState(() => size !== "screen" && opensAsDrawer());
  const isUp = useRisesOnceDrawn(isDrawer && entrance);
  useClosesOnBack(isPresent, () => { if (dismissible) onClose(); });
  usePhoneControlsUnder(phone, isPresent);
  useKeepsFocusFromPage(sheet, isPresent);
  useEffect(() => (isUp && isPresent ? hidePageFromReaders() : undefined), [isUp, isPresent]);
  useDrawerTap(isDrawer, isPresent);
  usePageStepsBack(sheet, isDrawer && FULL_SIZES.has(size), isUp && isPresent);
  const contentLeaves = exit === "by-content";
  useEffect(() => { if (contentLeaves && !isPresent) leave?.(); }, [contentLeaves, isPresent, leave]);
  const alreadyInside = () => {
    const focused = document.activeElement;
    return focused instanceof HTMLElement && focused !== sheet.current && sheet.current?.contains(focused) ? focused : null;
  };
  const startsAt = () => initialFocus?.() ?? alreadyInside() ?? sheet.current?.querySelector<HTMLElement>("[data-autofocus]:not(:disabled)") ?? sheet.current;
  const looks = { "data-no-entrance": entrance ? undefined : "", "data-no-exit": exit ? undefined : "", "data-full": FULL_SIZES.has(size) ? "" : undefined };
  return (
    <WindowRoot
      open={isUp && (isPresent || contentLeaves)}
      presentation={isDrawer ? "sheet" : "dialog"}
      container={windowHome()}
      modal={isPresent && "trap-focus"}
      dismissible={dismissible}
      closeOnOutsidePress={closeOnOutsidePress}
      onOpenChange={(open, details) => {
        if (open) return;
        if (details.reason !== "escape-key" || !onEscape) return onClose();
        details.cancel();
        onEscape();
      }}
      onOpenChangeComplete={(open) => { if (!open) leave?.(); }}
    >
      {size !== "screen" && <DialogBackdrop {...looks} data-modal-scrim="" data-drawer={isDrawer ? "" : undefined} className="ui-window-scrim" />}
      <DialogContent
        {...rest}
        {...looks}
        onKeyDown={(event) => { onKeyDown?.(event); keepEscapeInside(event); }}
        ref={sheet}
        render={<div role={role} />}
        aria-modal="true"
        data-phone-modal-layer={phone ? "" : undefined}
        data-leaving={isPresent ? undefined : ""}
        initialFocus={startsAt}
        finalFocus={opener}
        className={cn("ui-window", size === "screen" ? "ui-window-screen" : !isDrawer && SIZES[size], className)}
      >
        <InDrawer value={isDrawer}><PopupsHere>{children}</PopupsHere></InDrawer>
      </DialogContent>
    </WindowRoot>
  );
}
