import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { motion, useMotionValue, useTransform } from "motion/react";
import { TranscriptStaging } from "@/components/organisms/chat/transcript-staging";
import { wakeSystemControls } from "@/lib/system-control";
import { canScroll, ownsDrag, useDrag } from "./gesture";
import { playLayers, type SlidePath, type SlideRun } from "./layer-slide";
import { replyRowAt } from "./swipe-reply";
import { prefersReducedMotion, settleTo, sheetNav, springPath, system } from "./motion";
import { PlatformContext } from "./platform";

const NavLeavingContext = createContext(false);

export function useNavLeaving(): boolean {
  return useContext(NavLeavingContext);
}

function readSafeTop(el: HTMLElement): number {
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;visibility:hidden;height:var(--m-safe-top)";
  el.appendChild(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();
  return height;
}

const UNDER_SHIFT = 0.3;

const UIKIT_POP_LOOKAHEAD_S = 0.35;
const UIKIT_POP_DISTANCE = 187.5;

export function finishesBack(position: number, velocity: number, width: number): boolean {
  return position + velocity * UIKIT_POP_LOOKAHEAD_S > Math.min(UIKIT_POP_DISTANCE, width / 2);
}

const NAV = { stiffness: system.stiffness, damping: system.damping };
const SNAPPY_NAV = { stiffness: sheetNav.stiffness, damping: sheetNav.damping };
const LOAD_WAIT_MS = 150;

function transcriptLoading(el: HTMLElement): boolean {
  return el.querySelector("[role='log'][aria-busy='true']") !== null;
}

function whenPainted(el: HTMLElement, signal: { cancelled: boolean }): Promise<void> {
  return new Promise((resolve) => {
    const started = performance.now();
    const tick = (now: number) => {
      if (signal.cancelled) return;
      if (!transcriptLoading(el) || now - started > LOAD_WAIT_MS) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(() => (typeof window === "undefined" ? 390 : window.innerWidth));
  useLayoutEffect(() => {
    const measure = () => setWidth(ref.current?.clientWidth || window.innerWidth);
    measure();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "function" && ref.current ? new ResizeObserver(measure) : null;
    if (observer && ref.current) observer.observe(ref.current);
    return () => { window.removeEventListener("resize", measure); observer?.disconnect(); };
  }, [ref]);
  return width;
}

export function NavStack({ base, page, pageKey, entrance = "slide", onBack, onKeep, onSettled, onSlide, onLeave, snappy = false, ignoresBackGesture = false }: {
  base: ReactNode;
  page: ReactNode | null;
  pageKey: string | null;
  entrance?: "slide" | "instant";
  onBack: () => void;
  onKeep?: (key: string) => void;
  onSettled?: (shown: boolean) => void;
  onSlide?: (path: SlidePath | null) => void;
  onLeave?: () => void;
  snappy?: boolean;
  ignoresBackGesture?: boolean;
}) {
  const navRef = useRef<HTMLDivElement>(null);
  const width = useWidth(navRef);
  const x = useMotionValue(width);
  const baseX = useTransform(x, (value) => -UNDER_SHIFT * (width - value));
  const dim = useTransform(x, [0, width], [1, 0]);
  const pageOpacity = useMotionValue(1);
  const [shownKey, setShownKey] = useState<string | null>(null);
  const lastPage = useRef<ReactNode>(null);
  const [moving, setMoving] = useState(false);
  const [leavingPage, setLeavingPage] = useState(false);
  const run = useRef<SlideRun | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLDivElement>(null);
  const dimRef = useRef<HTMLDivElement>(null);
  const settled = useRef(onSettled);
  settled.current = onSettled;
  const slid = useRef(onSlide);
  slid.current = onSlide;
  const leaving = useRef(onLeave);
  leaving.current = onLeave;
  const kept = useRef(onKeep);
  kept.current = onKeep;
  const shownNow = useRef(shownKey);
  shownNow.current = shownKey;
  if (page) lastPage.current = page;

  const sliding = useRef(false);
  const waiting = useRef(new Set<() => void>());
  const [covered, setCovered] = useState(false);
  const safeTop = useRef(0);
  const lockSafeTop = useCallback(() => {
    const el = pageRef.current;
    if (!el) return;
    const top = safeTop.current || readSafeTop(el);
    if (top > 0) el.style.setProperty("--m-safe-top", `${top}px`);
  }, []);
  const unlockSafeTop = useCallback(() => {
    pageRef.current?.style.removeProperty("--m-safe-top");
  }, []);
  const landed = useCallback(() => {
    unlockSafeTop();
    if (pageRef.current) safeTop.current = readSafeTop(pageRef.current);
    setCovered(true);
    sliding.current = false;
    const steps = [...waiting.current];
    waiting.current.clear();
    for (const step of steps) step();
  }, [unlockSafeTop]);
  const gone = useCallback(() => {
    sliding.current = false;
    waiting.current.clear();
  }, []);
  const staging = useMemo<TranscriptStaging>(() => ({
    afterSlide: (step) => {
      if (!sliding.current) { step(); return () => {}; }
      waiting.current.add(step);
      return () => { waiting.current.delete(step); };
    },
  }), []);

  const go = useCallback((target: number, velocity: number | null, done?: () => void) => {
    const carried = run.current?.stop() ?? 0;
    setMoving(true);
    wakeSystemControls();
    const finish = () => { setMoving(false); wakeSystemControls(); done?.(); };
    if (prefersReducedMotion()) {
      x.set(0);
      const fade = settleTo(pageOpacity, target === 0 ? 1 : 0, 0, () => { x.set(target); finish(); });
      run.current = { stop: () => { fade.stop(); return 0; } };
      return;
    }
    const page = pageRef.current;
    const springConfig = snappy ? SNAPPY_NAV : NAV;
    const pushSpeed = snappy ? sheetNav.push : system.push;
    const toward = Math.sign(target - x.get());
    const speed = velocity ?? (carried !== 0 ? carried : toward * width * pushSpeed);
    if (!page || typeof page.animate !== "function") {
      run.current = { stop: () => { controls.stop(); return 0; } };
      const controls = settleTo(x, target, speed, finish, springConfig);
      return;
    }
    const path = springPath(x.get(), target, speed, springConfig);
    run.current = playLayers(path, { el: page, at: (p) => ({ transform: `translateX(${p}px)` }) }, [
      { el: baseRef.current, at: (p) => ({ transform: `translateX(${-UNDER_SHIFT * (width - p)}px)` }) },
      { el: dimRef.current, at: (p) => ({ opacity: 1 - p / width }) },
    ], { axis: "x", rest: (at) => x.set(at), landed: finish, stopped: () => slid.current?.(null) });
    slid.current?.(path);
  }, [x, pageOpacity, width, snappy]);

  const preparing = useRef<{ cancelled: boolean } | null>(null);
  const popping = useRef(false);
  const push = useCallback(() => {
    if (preparing.current) preparing.current.cancelled = true;
    const signal = { cancelled: false };
    preparing.current = signal;
    sliding.current = true;
    setLeavingPage(false);
    unlockSafeTop();
    run.current?.stop();
    x.set(width);
    pageOpacity.set(prefersReducedMotion() ? 0 : 1);
    setMoving(true);
    const slideIn = () => {
      if (signal.cancelled) return;
      preparing.current = null;
      go(0, null, () => { landed(); settled.current?.(true); });
    };
    const el = pageRef.current;
    if (el && !transcriptLoading(el)) { slideIn(); return; }
    requestAnimationFrame(() => {
      void (el ? whenPainted(el, signal) : Promise.resolve()).then(slideIn);
    });
  }, [go, landed, unlockSafeTop, x, pageOpacity, width]);

  const pushInstantly = useCallback(() => {
    if (preparing.current) preparing.current.cancelled = true;
    preparing.current = null;
    popping.current = false;
    setLeavingPage(false);
    unlockSafeTop();
    run.current?.stop();
    setMoving(false);
    x.set(0);
    pageOpacity.set(1);
    landed();
    settled.current?.(true);
  }, [landed, unlockSafeTop, x, pageOpacity]);

  const popped = useCallback(() => {
    popping.current = false;
    setLeavingPage(false);
    unlockSafeTop();
    setCovered(false);
    setShownKey(null);
    lastPage.current = null;
    gone();
    settled.current?.(false);
  }, [gone, unlockSafeTop]);
  const pop = useCallback(() => {
    if (preparing.current) preparing.current.cancelled = true;
    preparing.current = null;
    popping.current = true;
    sliding.current = true;
    lockSafeTop();
    setLeavingPage(true);
    leaving.current?.();
    setMoving(true);
    go(width, null, popped);
  }, [go, lockSafeTop, popped, width]);
  const unpop = useCallback(() => {
    if (preparing.current) preparing.current.cancelled = true;
    const signal = { cancelled: false };
    preparing.current = signal;
    popping.current = false;
    sliding.current = true;
    setLeavingPage(false);
    unlockSafeTop();
    run.current?.stop();
    requestAnimationFrame(() => {
      if (signal.cancelled) return;
      preparing.current = null;
      go(0, null, () => { landed(); settled.current?.(true); });
    });
  }, [go, landed, unlockSafeTop]);

  useLayoutEffect(() => {
    if (pageKey && page) {
      if (popping.current) { setShownKey(pageKey); if (entrance === "instant") pushInstantly(); else unpop(); return; }
      if (shownKey === pageKey) return;
      if (shownKey && x.get() < width / 2) { setShownKey(pageKey); return; }
      setShownKey(pageKey);
      if (entrance === "instant") pushInstantly(); else push();
    } else if (shownKey && !popping.current) {
      pop();
    }
  }, [pageKey, Boolean(page)]);

  useEffect(() => { if (shownKey && !moving) x.set(0); }, [width]);

  const takeHold = useCallback(() => {
    run.current?.stop();
    if (popping.current && shownNow.current) kept.current?.(shownNow.current);
    popping.current = false;
    setLeavingPage(false);
    lockSafeTop();
    slid.current?.(null);
    sliding.current = true;
    setMoving(true);
    wakeSystemControls();
    leaving.current?.();
    const active = document.activeElement;
    if (active instanceof HTMLElement && pageRef.current?.contains(active)) active.blur();
  }, [lockSafeTop]);

  const platform = useContext(PlatformContext);
  const backed = useRef(onBack);
  backed.current = onBack;
  const gesture = useRef(false);
  const ignoresBack = useRef(ignoresBackGesture);
  ignoresBack.current = ignoresBackGesture;
  useEffect(() => platform?.onBackGesture?.((event) => {
    if (event.phase === "start") {
      if (!shownNow.current || popping.current || ignoresBack.current) return false;
      takeHold();
      gesture.current = true;
    }
    if (!gesture.current) return false;
    switch (event.phase) {
      case "start": case "progress":
        x.set(Math.max(0, event.progress) * width);
        return true;
      case "cancel":
        gesture.current = false;
        go(0, null, landed);
        return true;
      case "commit":
        gesture.current = false;
        popping.current = true;
        lockSafeTop();
        setLeavingPage(true);
        go(width, null, () => { popped(); backed.current(); });
        return true;
    }
  }), [platform, takeHold, go, landed, lockSafeTop, popped, x, width]);

  useDrag(pageRef, {
    axis: "x",
    enabled: Boolean(shownKey),
    claim: (s, start) => s.dx > 0 && !ownsDrag(s.target) && !canScroll(s.target, pageRef.current!, "x", -1) && !replyRowAt(s.target, start.x),
    onStart: takeHold,
    onMove: (s) => {
      const pos = Math.max(0, s.dx);
      x.set(pos);
      slid.current?.({ duration: 0, points: [pos] });
      wakeSystemControls();
    },
    onEnd: (s) => {
      if (finishesBack(x.get(), s.vx, width)) {
        popping.current = true;
        lockSafeTop();
        setLeavingPage(true);
        go(width, Math.max(s.vx, 0), () => { popped(); onBack(); });
      } else {
        go(0, s.vx, landed);
      }
    },
    onCancel: () => go(0, null, landed),
  });

  const pageShown = Boolean(shownKey);
  const still = prefersReducedMotion();
  return (
    <div ref={navRef} className="mobile-nav relative h-full w-full overflow-hidden bg-app">
      <motion.div
        ref={baseRef}
        className="absolute inset-0"
        style={{ x: pageShown && !still ? baseX : 0, willChange: moving ? "transform" : undefined, isolation: pageShown ? "isolate" : undefined }}
        inert={pageShown && covered ? true : undefined}
        aria-hidden={pageShown && covered ? true : undefined}
      >
        {base}
        {pageShown && <motion.div ref={dimRef} aria-hidden className="pointer-events-none absolute inset-0 bg-[rgb(10_10_12/0.10)]" style={{ opacity: still ? pageOpacity : dim }} />}
      </motion.div>
      {pageShown && (
        <motion.div
          ref={pageRef}
          key={shownKey}
          className="mobile-page absolute inset-0 bg-app"
          data-moving={moving ? "" : undefined}
          data-leaving={leavingPage ? "" : undefined}
          style={{ x, opacity: pageOpacity, willChange: moving ? "transform" : undefined }}
        >
          <NavLeavingContext.Provider value={leavingPage}>
            <TranscriptStaging value={staging}>{page ?? lastPage.current}</TranscriptStaging>
          </NavLeavingContext.Provider>
        </motion.div>
      )}
    </div>
  );
}
