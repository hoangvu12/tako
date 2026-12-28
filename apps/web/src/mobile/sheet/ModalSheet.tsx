import { useState, useRef, useLayoutEffect, useCallback, useEffect } from "react";
import { useMotionValue, useTransform, useReducedMotion, useMotionValueEvent, animate, motion } from "motion/react";
import { cn } from "@/lib/cn";
import { PopupsHere } from "@/components/molecules/PopupsHere";
import { closesOnBack } from "../back-layers";
import { useDrag, ownsDrag, canScroll } from "../gesture";
import { haptic } from "../haptics";
import { settleTo, dur, ease, system, rubberband, projectRelease } from "../motion";
import { SheetHeader, SheetBody } from "./sheet-parts";
import type { SheetProps } from "./sheet-props";
import { recedeStyle, SYSTEM, slideOnCompositor } from "./sheet-slide";

export function ModalSheet({ open, onClose, title, label, children, full = false, back, trailing, bodyClassName, flush = false, recede = full, layerClassName }: SheetProps) {
  const [mounted, setMounted] = useState(open);
  const closing = useRef(false);
  const fade = useMotionValue(1);
  const sheetRef = useRef<HTMLDivElement>(null);
  const height = useRef(800);
  const y = useMotionValue(typeof window === "undefined" ? 800 : window.innerHeight);
  const scrim = useTransform(y, (value) => Math.max(0, Math.min(1, 1 - value / Math.max(1, height.current))));
  const run = useRef<{ stop: () => void } | null>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const [moving, setMoving] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const scrimPressed = useRef(false);
  const flungAway = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const openRef = useRef(open);
  openRef.current = open;
  const reduced = useReducedMotion();
  const page = useRef<HTMLElement | null>(null);
  useMotionValueEvent(scrim, "change", (progress) => {
    const nav = page.current;
    if (!nav || reduced) return;
    const style = recedeStyle(progress);
    nav.style.transform = style?.transform ?? "";
    const corners = style ? recedeStyle(1)!.borderRadius : "";
    if (nav.style.borderRadius !== corners) nav.style.borderRadius = corners;
    if (nav.style.transformOrigin !== "50% 0px") nav.style.transformOrigin = "50% 0";
  });
  useLayoutEffect(() => {
    if (!mounted || !recede) return;
    page.current = sheetRef.current?.closest(".tako-mobile")?.querySelector<HTMLElement>(":scope > .mobile-nav") ?? null;
    return () => {
      const nav = page.current;
      if (nav) { nav.style.transform = ""; nav.style.borderRadius = ""; }
      page.current = null;
    };
  }, [mounted, recede]);

  if (open && !mounted) setMounted(true);

  const go = useCallback((target: number, velocity: number, done?: () => void) => {
    run.current?.stop();
    setMoving(true);
    run.current = settleTo(y, target, velocity, () => { setMoving(false); done?.(); }, SYSTEM);
  }, [y]);
  const slide = useCallback((to: number, velocity: number, done: () => void) => {
    run.current?.stop();
    setMoving(true);
    const finish = () => { setMoving(false); done(); };
    const el = sheetRef.current;
    if (Math.abs(y.get() - to) < 0.5 && (!reduced || fade.get() === (to <= 0 ? 1 : 0))) { finish(); return; }
    if (reduced) {
      if (to <= 0) y.set(0);
      const fading = animate(fade, to <= 0 ? 1 : 0, { duration: dur.fast, ease: ease.out, onComplete: () => { y.set(to); finish(); } });
      run.current = { stop: () => fading.stop() };
      return;
    }
    if (!el || typeof el.animate !== "function") {
      const controls = settleTo(y, to, velocity, finish, SYSTEM);
      run.current = { stop: () => controls.stop() };
      return;
    }
    run.current = slideOnCompositor({ sheet: el, scrim: scrimRef.current, page: recede ? page.current : null }, y, to, velocity, height.current, finish);
  }, [y, fade, reduced, recede]);

  useLayoutEffect(() => {
    if (!mounted) return;
    const sheet = sheetRef.current;
    if (!sheet) return;
    height.current = sheet.getBoundingClientRect().height;
    if (open) {
      if (!closing.current) opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      sheet.focus({ preventScroll: true });
      haptic("sheet");
      flungAway.current = false;
      if (closing.current) {
        closing.current = false;
        slide(0, -system.push * height.current, () => {});
        return;
      }
      y.set(height.current);
      fade.set(reduced ? 0 : 1);
      const start = requestAnimationFrame(() => slide(0, -system.push * height.current, () => {}));
      return () => cancelAnimationFrame(start);
    } else {
      if (!flungAway.current) haptic("sheet");
      flungAway.current = false;
      closing.current = true;
      slide(height.current + 24, system.push * height.current, () => {
        closing.current = false;
        const focusLeftSheet = document.activeElement !== document.body && !sheet.contains(document.activeElement);
        setMounted(false);
        if (!focusLeftSheet) opener.current?.focus({ preventScroll: true });
      });
    }
  }, [open, mounted]);

  useEffect(() => {
    if (!open) return;
    return closesOnBack(() => closeRef.current());
  }, [open]);

  useDrag(sheetRef, {
    axis: "y",
    enabled: mounted && open,
    claim: (s) => {
      if (ownsDrag(s.target)) return false;
      const root = sheetRef.current!;
      return s.dy > 0 ? !canScroll(s.target, root, "y", -1) : !canScroll(s.target, root, "y", 1);
    },
    onStart: () => {
      run.current?.stop();
      height.current = sheetRef.current?.getBoundingClientRect().height ?? height.current;
      setMoving(true);
    },
    onMove: (s) => y.set(s.dy > 0 ? s.dy : rubberband(s.dy, 48)),
    onEnd: (s) => {
      const landing = projectRelease(Math.max(0, y.get()), s.vy);
      if (y.get() > 0 && (landing > height.current * 0.5 || s.vy > 700)) {
        haptic("sheet");
        flungAway.current = true;
        slide(height.current + 24, Math.max(s.vy, 0), () => {
          closeRef.current();
          requestAnimationFrame(() => {
            if (!openRef.current) return;
            flungAway.current = false;
            slide(0, 0, () => {});
          });
        });
      } else {
        go(0, s.vy);
      }
    },
    onCancel: () => go(0, 0),
  });

  if (!mounted) return null;
  return (
    <motion.div className={cn("mobile-sheet-layer fixed inset-0", layerClassName ?? "z-40", !open && "pointer-events-none")} data-sheet-open="" style={{ opacity: fade }} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}>
      <motion.div ref={scrimRef} aria-hidden className={cn("absolute inset-0", full ? "bg-[rgb(12_12_14/0.42)]" : "bg-[rgb(12_12_14/0.30)]")} style={{ opacity: scrim }}
        onPointerDown={() => { scrimPressed.current = true; }}
        onClick={() => { if (scrimPressed.current) onClose(); scrimPressed.current = false; }} />
      <motion.div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={label ?? (typeof title === "string" ? title : undefined)}
        tabIndex={-1}
        data-sheet-fit={full ? undefined : ""}
        className={cn(
          "mobile-sheet absolute inset-x-0 bottom-0 flex flex-col overflow-hidden rounded-t-[28px] bg-(--m-sheet-page) outline-none",
          full ? "top-[calc(var(--m-safe-top)+10px)]" : "max-h-[calc(100%-var(--m-safe-top)-10px)]",
        )}
        style={{ y, willChange: moving ? "transform" : undefined }}
      >
        <PopupsHere>
          <div aria-hidden className={cn("mx-auto h-[5px] w-9 shrink-0 rounded-full bg-ink/[0.14]", flush ? "pointer-events-none absolute inset-x-0 top-2 z-50" : "mt-2")} />
          {!flush && <SheetHeader title={title} back={back} onClose={onClose} trailing={trailing} className="pt-1.5" />}
          <SheetBody underBar={false} className={bodyClassName}>{children}</SheetBody>
        </PopupsHere>
      </motion.div>
    </motion.div>
  );
}
