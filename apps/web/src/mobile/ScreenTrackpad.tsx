import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { t } from "@/lib/i18n";
import type { HapticKind } from "./platform";
import { FIT_VIEW, PointerDispatchQueue, TrackpadGestures, clampRemotePoint, clampView, clientToRemote, containRect, followCursor, moveCursor, pointerEvents, remoteToClient, resizeView, wheelEvents, wheelSteps, zoomView, type FrameRect, type FrameSize, type ScreenView, type TrackpadAction } from "./screen-trackpad";
import { idleDirectTouch, directTouch } from "./takeover/direct-touch";
import { claimTouches } from "./takeover/claim-touches";
import { watchPicture } from "./takeover/watch-picture";
import { useRemoteKeyboard } from "./takeover/use-remote-keyboard";

export interface RemoteInput {
  size(): { width: number; height: number } | null;
  pointer(x: number, y: number, mask: number): void;
  key(keysym: number, code: string): void;
  text(text: string): void;
}

const TRACKPAD_SURFACE = "[data-computer-fullscreen]";
const OWN_TOUCHES = "button, a, input, textarea, select, [data-computer-control], [data-takeover-help-sheet], [data-browser-surface] [role=dialog], [role=listbox], [role=menu]";
const OPEN_MENU = "[aria-haspopup=menu][aria-expanded=true]";
const BLOCKED_EMULATED_EVENTS = ["mousedown", "mouseup", "click", "dblclick", "contextmenu", "selectstart"] as const;

export function ScreenTrackpad({ screen, input, keyboard, haptic, label, mode = "trackpad", recenterNonce = 0 }: {
  screen: RefObject<HTMLElement | null>;
  input: RemoteInput;
  keyboard: RefObject<HTMLInputElement | null>;
  haptic?: (kind: HapticKind) => void;
  label: string;
  mode?: "trackpad" | "direct";
  recenterNonce?: number;
}) {
  const pad = useRef<HTMLDivElement>(null);
  const cursorEl = useRef<HTMLDivElement>(null);
  const remote = useRef(input);
  remote.current = input;
  const buzz = useRef(haptic);
  buzz.current = haptic;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const live = useRef({
    gestures: new TrackpadGestures(),
    view: FIT_VIEW as ScreenView,
    cursor: null as { x: number; y: number } | null,
    remoteSize: null as { width: number; height: number } | null,
    mask: 0,
    wheel: { x: 0, y: 0 },
    frame: { width: 0, height: 0 },
    raf: 0,
    hold: 0 as ReturnType<typeof setTimeout> | 0,
    direct: idleDirectTouch(),
    repaint: null as (() => void) | null,
  });

  useEffect(() => {
    const state = live.current;
    if (mode === "direct") {
      if (state.mask && state.cursor) remote.current.pointer(state.cursor.x, state.cursor.y, 0);
      state.mask = 0;
      state.gestures.cancel();
      clearTimeout(state.hold);
      if (cursorEl.current) cursorEl.current.style.opacity = "0";
    } else {
      if (state.mask && state.direct.lastDesktop) {
        remote.current.pointer(state.direct.lastDesktop.x, state.direct.lastDesktop.y, 0);
      }
      state.mask = 0;
      state.direct.lastDesktop = null;
      state.direct.touches.clear();
      state.direct.phase = "idle";
      clearTimeout(state.direct.hold);
      state.repaint?.();
    }
  }, [mode]);

  useEffect(() => {
    if (!recenterNonce) return;
    const state = live.current;
    const size = remote.current.size();
    state.view = FIT_VIEW;
    if (size) {
      state.remoteSize = { width: size.width, height: size.height };
      state.cursor = { x: size.width / 2, y: size.height / 2 };
    }
    state.repaint?.();
  }, [recenterNonce]);

  useLayoutEffect(() => {
    const state = live.current;
    const element = pad.current;
    const picture = screen.current;
    const surface = element?.closest<HTMLElement>(TRACKPAD_SURFACE);
    if (!element || !picture || !surface) return;
    const giveTouchesBack = claimTouches(surface);

    const desktop = (): { width: number; height: number } | null => {
      const size = remote.current.size();
      if (!size || size.width <= 0 || size.height <= 0) return null;
      return size;
    };

    const syncCursorToBounds = (): { size: FrameSize; cursor: { x: number; y: number } } | null => {
      const size = desktop();
      if (!size) return null;
      const prev = state.remoteSize;
      if (!prev || prev.width !== size.width || prev.height !== size.height) {
        state.remoteSize = { width: size.width, height: size.height };
        state.cursor = state.cursor
          ? clampRemotePoint(state.cursor, { w: size.width, h: size.height })
          : { x: size.width / 2, y: size.height / 2 };
        dispatcher.reset();
      } else if (!state.cursor) {
        state.cursor = { x: size.width / 2, y: size.height / 2 };
      }
      return { size: { w: size.width, h: size.height }, cursor: state.cursor };
    };

    const dispatcher = new PointerDispatchQueue((x, y, mask) => remote.current.pointer(x, y, mask));

    const fitRect = (): FrameRect | null => {
      const size = desktop();
      const canvas = picture.querySelector("canvas");
      if (!size || !canvas) return null;
      const outer = element.getBoundingClientRect();
      const inner = canvas.getBoundingClientRect();
      const { view } = state;
      const unzoomedInner: FrameRect = {
        left: (inner.left - outer.left - view.x) / view.scale,
        top: (inner.top - outer.top - view.y) / view.scale,
        width: inner.width / view.scale,
        height: inner.height / view.scale,
      };
      if (unzoomedInner.width <= 0 || unzoomedInner.height <= 0) return null;
      if (getComputedStyle(canvas).objectFit === "contain") {
        return containRect(unzoomedInner, { w: size.width, h: size.height });
      }
      return unzoomedInner;
    };

    const clientToDesktop = (clientX: number, clientY: number, clamp = true) => {
      const size = desktop();
      const box = fitRect();
      if (!size || !box || !box.width || !box.height) return null;
      const outer = element.getBoundingClientRect();
      const { view } = state;
      const unzoomed = {
        x: (clientX - outer.left - view.x) / view.scale,
        y: (clientY - outer.top - view.y) / view.scale,
      };
      if (!clamp && (
        unzoomed.x < box.left ||
        unzoomed.y < box.top ||
        unzoomed.x > box.left + box.width ||
        unzoomed.y > box.top + box.height
      )) {
        return null;
      }
      return clientToRemote(unzoomed, box, { w: size.width, h: size.height });
    };

    const paintOverlay = (flush: boolean) => {
      const isTrackpad = modeRef.current === "trackpad";
      const tracked = isTrackpad ? syncCursorToBounds() : null;
      const box = fitRect();
      if (isTrackpad && tracked) {
        if (flush) {
          dispatcher.queueMove(tracked.cursor.x, tracked.cursor.y, state.mask);
          dispatcher.flushMove();
        }
        if (box) {
          const client = remoteToClient(tracked.cursor, box, tracked.size);
          state.view = followCursor(state.view, client.x, client.y, state.frame.width, state.frame.height);
        }
      }
      const { view } = state;
      const nextOrigin = "0 0";
      if (picture.style.transformOrigin !== nextOrigin) picture.style.transformOrigin = nextOrigin;
      const nextTransform = view.scale === 1 ? "" : `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`;
      if (picture.style.transform !== nextTransform) picture.style.transform = nextTransform;
      if (cursorEl.current) {
        if (isTrackpad && tracked && box) {
          const client = remoteToClient(tracked.cursor, box, tracked.size);
          const x = view.x + client.x * view.scale;
          const y = view.y + client.y * view.scale;
          const cursorTransform = `translate3d(${x}px, ${y}px, 0)`;
          if (cursorEl.current.style.transform !== cursorTransform) cursorEl.current.style.transform = cursorTransform;
          if (cursorEl.current.style.opacity !== "1") cursorEl.current.style.opacity = "1";
        } else if (cursorEl.current.style.opacity !== "0") {
          cursorEl.current.style.opacity = "0";
        }
      }
    };

    const paint = () => {
      state.raf = 0;
      paintOverlay(true);
    };
    const schedule = () => { state.raf ||= requestAnimationFrame(paint); };
    state.repaint = schedule;

    const flushPendingMove = () => {
      const tracked = syncCursorToBounds();
      if (!tracked) return null;
      if (state.raf) {
        cancelAnimationFrame(state.raf);
        state.raf = 0;
      }
      if (!dispatcher.hasSent(tracked.cursor.x, tracked.cursor.y, state.mask)) {
        dispatcher.queueMove(tracked.cursor.x, tracked.cursor.y, state.mask);
      }
      dispatcher.flushMove();
      return tracked;
    };

    const emitWheel = (pt: { x: number; y: number }, size: FrameSize | null, dx: number, dy: number, mask: number) => {
      const vertical = wheelSteps(state.wheel.y, dy);
      const horizontal = wheelSteps(state.wheel.x, dx);
      state.wheel = { x: horizontal.rest, y: vertical.rest };
      for (const [x, y, nextMask] of [...wheelEvents(vertical.steps, false, pt.x, pt.y, mask), ...wheelEvents(horizontal.steps, true, pt.x, pt.y, mask)]) {
        dispatcher.send(x, y, nextMask, size);
      }
    };
    const emitClick = (pt: { x: number; y: number }, size: FrameSize | null, buttonMask: number, feedback: HapticKind) => {
      dispatcher.queueMove(pt.x, pt.y, 0);
      dispatcher.send(pt.x, pt.y, buttonMask, size);
      dispatcher.send(pt.x, pt.y, 0, size);
      buzz.current?.(feedback);
    };
    const scrollOrPan = (dx: number, dy: number, center: { x: number; y: number }) => {
      if (state.view.scale > 1.01) {
        state.view = clampView({ ...state.view, x: state.view.x + dx, y: state.view.y + dy }, state.frame.width, state.frame.height);
        schedule();
        return;
      }
      const size = desktop();
      const pt = clientToDesktop(center.x, center.y);
      if (pt) emitWheel(pt, size ? { w: size.width, h: size.height } : null, dx, dy, 0);
    };
    const run = (actions: TrackpadAction[]) => {
      for (const action of actions) {
        if (action.kind === "move") {
          const tracked = syncCursorToBounds();
          const box = fitRect();
          if (!tracked || !box || !box.width) continue;
          const pxPerFrame = tracked.size.w / box.width;
          state.cursor = moveCursor(
            tracked.cursor,
            action,
            { width: tracked.size.w, height: tracked.size.h },
            pxPerFrame,
            state.view.scale,
          );
          dispatcher.queueMove(state.cursor.x, state.cursor.y, state.mask);
          schedule();
        } else if (action.kind === "press" || action.kind === "click") {
          const tracked = flushPendingMove();
          if (!tracked) continue;
          for (const [x, y, mask] of pointerEvents(action, tracked.cursor.x, tracked.cursor.y, state.mask)) {
            dispatcher.send(x, y, mask, tracked.size);
            if (action.kind === "press") state.mask = mask;
          }
          paintOverlay(false);
          if (action.kind === "click" || action.down) buzz.current?.(action.kind === "press" ? "medium" : "light");
        } else if (action.kind === "scroll") {
          const tracked = flushPendingMove();
          if (!tracked) continue;
          emitWheel(tracked.cursor, tracked.size, action.dx, action.dy, state.mask);
        } else {
          const rect = element.getBoundingClientRect();
          state.view = zoomView(state.view, { ...action, cx: action.cx - rect.left, cy: action.cy - rect.top }, state.frame.width, state.frame.height);
          schedule();
        }
      }
      clearTimeout(state.hold);
      const due = state.gestures.holdDueAt();
      if (due !== null) state.hold = setTimeout(() => run(state.gestures.hold(performance.now())), Math.max(0, due - performance.now()));
    };

    const direct = directTouch(state, { element, desktop, clientToDesktop, dispatcher, click: emitClick, scrollOrPan, schedule });

    const measure = (flush = false) => {
      const next = { width: element.clientWidth, height: element.clientHeight };
      state.view = resizeView(state.view, state.frame, next);
      state.frame = next;
      paintOverlay(flush);
    };
    measure(false);

    const stopWatching = watchPicture(element, picture, () => measure(false));

    const touching = (event: PointerEvent) => modeRef.current === "direct"
      ? state.direct.touches.has(event.pointerId)
      : state.gestures.hasTouch(event.pointerId);
    const handlers = {
      down(event: PointerEvent) {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        if (event.target instanceof Element && event.target.closest(OWN_TOUCHES)) return;
        if (surface.querySelector(OPEN_MENU)) return;
        // iOS Safari: a cancelled pointerdown keeps focus, and so the keyboard, and sends no compatibility mouse events.
        event.preventDefault();
        surface.setPointerCapture?.(event.pointerId);
        measure(false);
        if (modeRef.current === "direct") direct.down(event);
        else run(state.gestures.down(event.pointerId, event.clientX, event.clientY, event.timeStamp));
      },
      move(event: PointerEvent) {
        if (!touching(event)) return;
        event.preventDefault();
        if (modeRef.current === "direct") {
          direct.move(event);
          return;
        }
        const samples = event.getCoalescedEvents?.().length ? event.getCoalescedEvents() : [event];
        for (const sample of samples) {
          run(state.gestures.move(event.pointerId, sample.clientX, sample.clientY, sample.timeStamp || event.timeStamp));
        }
      },
      up(event: PointerEvent) {
        if (!touching(event)) return;
        event.preventDefault();
        if (modeRef.current === "direct") direct.up(event);
        else run(state.gestures.up(event.pointerId, event.timeStamp));
      },
      cancel(event: PointerEvent) {
        if (!touching(event)) return;
        if (modeRef.current === "direct") direct.cancel();
        else run(state.gestures.cancel());
      },
      blockEmulated(event: Event) {
        if (event.target instanceof Element && event.target.closest(OWN_TOUCHES)) return;
        event.preventDefault();
      },
    };
    const passiveFalse = { passive: false } as const;
    const captureBlock = { passive: false, capture: true } as const;
    surface.addEventListener("pointerdown", handlers.down, passiveFalse);
    surface.addEventListener("pointermove", handlers.move, passiveFalse);
    surface.addEventListener("pointerup", handlers.up, passiveFalse);
    surface.addEventListener("pointercancel", handlers.cancel, passiveFalse);
    surface.addEventListener("lostpointercapture", handlers.cancel);
    for (const type of BLOCKED_EMULATED_EVENTS) {
      surface.addEventListener(type, handlers.blockEmulated, captureBlock);
    }
    return () => {
      surface.removeEventListener("pointerdown", handlers.down);
      surface.removeEventListener("pointermove", handlers.move);
      surface.removeEventListener("pointerup", handlers.up);
      surface.removeEventListener("pointercancel", handlers.cancel);
      surface.removeEventListener("lostpointercapture", handlers.cancel);
      for (const type of BLOCKED_EMULATED_EVENTS) {
        surface.removeEventListener(type, handlers.blockEmulated, true);
      }
      stopWatching();
      giveTouchesBack();
      cancelAnimationFrame(state.raf);
      state.raf = 0;
      clearTimeout(state.hold);
      clearTimeout(state.direct.hold);
      state.gestures.cancel();
      state.direct.touches.clear();
      state.direct.phase = "idle";
      dispatcher.reset();
      state.repaint = null;
      const releasePt = state.direct.lastDesktop ?? state.cursor;
      if (state.mask && releasePt) remote.current.pointer(releasePt.x, releasePt.y, 0);
      state.direct.lastDesktop = null;
      state.mask = 0;
      state.view = FIT_VIEW;
      picture.style.transform = "";
    };
  }, [screen]);

  useRemoteKeyboard(keyboard, remote);

  return (
    <>
      <div ref={pad} data-screen-trackpad="" role="application" aria-label={label}
        className="absolute inset-0 z-[2] touch-none select-none overscroll-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none] [-webkit-user-select:none]" />
      <div ref={cursorEl} data-screen-cursor="" aria-hidden="true" className="pointer-events-none absolute left-0 top-0 z-[3] opacity-0 will-change-transform">
        <svg width={16} height={24} viewBox="0 0 14 21" className="absolute -left-px -top-px drop-shadow-[0_1px_1.5px_rgb(0_0_0/0.35)]">
          <path d="M1 1v15.5l3.7-3.5 2.6 6 2.3-1-2.6-5.8H12z" fill="#141414" stroke="#fafafa" strokeWidth="1.6" strokeLinejoin="round" style={{ paintOrder: "stroke" }} />
        </svg>
      </div>
      <input ref={keyboard} type="text" data-screen-keyboard="" aria-label={t("desktopViewer.text")} defaultValue=""
        autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="enter"
        className="pointer-events-none absolute bottom-0 left-0 size-px opacity-0" style={{ fontSize: 16 }} />
    </>
  );
}
