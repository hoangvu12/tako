import { useState, useRef, useCallback, useEffect } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { PopupsHere } from "@/components/molecules/PopupsHere";
import { flushSystemControls } from "@/lib/system-control";
import { closesOnBack } from "../back-layers";
import { sheetsUp, sheetStep, frames, resendBar, BAR_RANK } from "../chrome";
import type { MobileChrome } from "../platform";
import { useSheetBar } from "./sheet-bar";
import type { SheetProps } from "./sheet-props";
import { useScrolledUnderBar, BarEdge, SheetBody } from "./sheet-parts";
import { windowHome } from "@/components/molecules/popup";

/** WebKit leaves padding-bottom out of scrollHeight once an overflow-y container overflows. */
export function measureSheetContentHeight(body: HTMLElement): number {
  const style = getComputedStyle(body);
  const padTop = Number.parseFloat(style.paddingTop) || 0;
  const padBottom = Number.parseFloat(style.paddingBottom) || 0;
  const fromScroll = body.scrollHeight - padTop - padBottom;
  let minTop = Infinity;
  let maxBottom = -Infinity;
  for (const child of Array.from(body.children)) {
    const rect = child.getBoundingClientRect();
    if (rect.height <= 0 && rect.width <= 0) continue;
    const childStyle = getComputedStyle(child);
    minTop = Math.min(minTop, rect.top - (Number.parseFloat(childStyle.marginTop) || 0));
    maxBottom = Math.max(maxBottom, rect.bottom + (Number.parseFloat(childStyle.marginBottom) || 0));
  }
  const fromChildren = maxBottom > minTop ? maxBottom - minTop : 0;
  return Math.ceil(Math.max(0, fromScroll, fromChildren));
}

export function SystemSheet({ chrome, open, onClose, title, label, children, full = false, back, actions, search, bodyClassName, flush = false, systemBar = false, layerClassName }: SheetProps & { chrome: MobileChrome }) {
  const [shown, setShown] = useState(() => open && sheetsUp.system);
  const { scrolled, onScrollCapture, startAtTop } = useScrolledUnderBar();
  const up = useRef(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const fullRef = useRef(full);
  fullRef.current = full;

  const contentHeight = useCallback(() => {
    const sheet = sheetRef.current, body = bodyRef.current;
    if (!sheet || !body) return 320;
    return measureSheetContentHeight(body);
  }, []);

  useEffect(() => {
    if (!open) return;
    let live = true;
    sheetsUp.opening += 1;
    sheetStep(async () => {
      sheetsUp.opening -= 1;
      if (!live) return;
      if (!sheetsUp.system) await chrome.freeze();
      else if (sheetsUp.count === 0) await chrome.resetPushStack?.();
      if (!live) return;
      setShown(true);
      if (!sheetsUp.system) {
        await frames(2);
        await flushSystemControls();
        await frames(1);
      }
      if (!live) return;
      up.current = true;
      sheetsUp.count += 1;
      if (sheetsUp.system) return;
      sheetsUp.system = true;
      await chrome.presentSheet(fullRef.current ? null : contentHeight());
      if (!live || fullRef.current) return;
      await frames(1);
      if (live && up.current) chrome.resizeSheet(contentHeight());
    });
    return () => {
      live = false;
      sheetStep(async () => {
        if (up.current) { up.current = false; sheetsUp.count -= 1; }
        if (sheetsUp.count > 0 || sheetsUp.opening > 0) { setShown(false); return; }
        if (sheetsUp.system) { sheetsUp.system = false; await chrome.dismissSheet(); resendBar(); }
        setShown(false);
        await frames(1);
        await flushSystemControls();
        await frames(1);
        await chrome.thaw();
      });
    };
  }, [open, chrome, contentHeight]);

  useEffect(() => chrome.onSheetDismissed(() => {
    if (!up.current) return;
    up.current = false;
    sheetsUp.count -= 1;
    sheetsUp.system = false;
    closeRef.current();
    resendBar();
    sheetStep(async () => {
      if (up.current || sheetsUp.count > 0 || sheetsUp.opening > 0 || sheetsUp.system) return;
      setShown(false);
      await frames(1);
      await chrome.thaw();
    });
  }), [chrome]);

  useEffect(() => {
    const body = bodyRef.current;
    if (!shown || full || !body) return;
    const observer = new ResizeObserver(() => { if (up.current) chrome.resizeSheet(contentHeight()); });
    for (const child of Array.from(body.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [shown, full, chrome, contentHeight]);

  useEffect(() => {
    if (!open) return;
    return closesOnBack(() => closeRef.current());
  }, [open]);

  const hasBack = Boolean(back);
  useEffect(() => { startAtTop(); }, [startAtTop, open, shown, title, hasBack]);

  useSheetBar(BAR_RANK.sheet, !shown ? null : flush && !systemBar ? "none" : "bar", { title, back, actions, search, onClose });

  if (!shown) return null;
  return createPortal(
    <div
      className={cn("mobile-sheet-layer fixed inset-0 bg-(--m-sheet-page)", layerClassName ?? "z-40", !open && "pointer-events-none")}
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}
      onScrollCapture={onScrollCapture}
    >
      <div ref={sheetRef} role="dialog" aria-modal="true" aria-label={label ?? (typeof title === "string" ? title : undefined)} tabIndex={-1} className={cn("mobile-sheet relative flex flex-col outline-none", full ? "h-full" : "max-h-full")}>
        <PopupsHere>
          {(!flush || systemBar) && <BarEdge scrolled={scrolled} />}
          <SheetBody ref={bodyRef} underBar hugs={!full} className={bodyClassName}>{children}</SheetBody>
        </PopupsHere>
      </div>
    </div>,
    windowHome(),
  );
}
