// Adapted from pingdotgg/t3code@00cdceb1 apps/web/src/browser/ServerBrowserSurface.tsx, MIT License, Copyright (c)
// 2026 T3 Tools Inc. (full text in third_party/t3-code/LICENSE); modified.
import { useCallback, useEffect, useRef, type PointerEvent, type RefObject } from "react";
import {
  previewStreamModifiers,
  type PreviewStreamControl,
  type PreviewStreamInput,
  type PreviewStreamMouseButton,
  type PreviewStreamViewport,
} from "@/lib/browser-stream-client";
import { mapToPage, operable, type PagePoint } from "./page-points";

const TAP_SLOP_PX = 8;
const MULTI_CLICK_MS = 500;
const MULTI_CLICK_SLOP_PX = 4;
const WHEEL_LINE_PX = 16;
const ONE_CLICK_EACH = { left: 1, middle: 1, right: 1, none: 1 };

type MouseInput = Extract<PreviewStreamInput, { type: "mouse" }>;
type WheelInput = Extract<PreviewStreamInput, { type: "wheel" }>;

interface TouchGesture {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  lastX: number;
  lastY: number;
  panning: boolean;
}

const buttonOf = (button: number): PreviewStreamMouseButton =>
  button === 0 ? "left" : button === 1 ? "middle" : button === 2 ? "right" : "none";

const pressedButtonOf = (buttons: number): PreviewStreamMouseButton =>
  buttons & 1 ? "left" : buttons & 2 ? "right" : buttons & 4 ? "middle" : "none";

export function usePagePointer({ canvasRef, viewportRef, hasFrameRef, controlRef, send, onPress }: {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  viewportRef: RefObject<PreviewStreamViewport | null>;
  hasFrameRef: RefObject<boolean>;
  controlRef: RefObject<PreviewStreamControl | null>;
  send: (message: PreviewStreamInput) => void;
  onPress: () => void;
}) {
  const pendingMoveRef = useRef<MouseInput | null>(null);
  const pendingWheelRef = useRef<WheelInput | null>(null);
  const inputFrameRef = useRef<number | null>(null);
  const mouseButtonsRef = useRef(0);
  const mouseClicksRef = useRef({ ...ONE_CLICK_EACH });
  const lastClickRef = useRef<{ button: PreviewStreamMouseButton; time: number; x: number; y: number; count: number } | null>(null);
  const touchRef = useRef<TouchGesture | null>(null);

  const letGo = useCallback(() => {
    if (inputFrameRef.current !== null) cancelAnimationFrame(inputFrameRef.current);
    inputFrameRef.current = null;
    pendingMoveRef.current = pendingWheelRef.current = null;
    mouseButtonsRef.current = 0;
    mouseClicksRef.current = { ...ONE_CLICK_EACH };
    lastClickRef.current = null;
    touchRef.current = null;
  }, []);

  const flushInput = useCallback(() => {
    if (inputFrameRef.current !== null) cancelAnimationFrame(inputFrameRef.current);
    inputFrameRef.current = null;
    const move = pendingMoveRef.current;
    const wheel = pendingWheelRef.current;
    pendingMoveRef.current = null;
    pendingWheelRef.current = null;
    if (move) send(move);
    if (wheel) send(wheel);
  }, [send]);

  const scheduleFlush = useCallback(() => {
    inputFrameRef.current ??= requestAnimationFrame(flushInput);
  }, [flushInput]);

  const queueWheel = useCallback((point: PagePoint, deltaX: number, deltaY: number, modifiers: number) => {
    const pending = pendingWheelRef.current;
    pendingWheelRef.current = { type: "wheel", x: point.x, y: point.y, deltaX: (pending?.deltaX ?? 0) + deltaX, deltaY: (pending?.deltaY ?? 0) + deltaY, modifiers };
    scheduleFlush();
  }, [scheduleFlush]);

  const pagePoint = useCallback((clientX: number, clientY: number, clamp: boolean): PagePoint | null => {
    const canvas = canvasRef.current;
    const viewport = viewportRef.current;
    if (!canvas || !viewport || !hasFrameRef.current || !operable(controlRef.current)) return null;
    return mapToPage(canvas.getBoundingClientRect(), canvas, viewport, clientX, clientY, clamp);
  }, [canvasRef, viewportRef, hasFrameRef, controlRef]);

  const countClick = (button: PreviewStreamMouseButton, x: number, y: number, time: number) => {
    const last = lastClickRef.current;
    const count = last && last.button === button && time - last.time < MULTI_CLICK_MS && Math.hypot(x - last.x, y - last.y) < MULTI_CLICK_SLOP_PX ? last.count + 1 : 1;
    lastClickRef.current = { button, time, x, y, count };
    return count;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // React attaches wheel listeners as passive, which cannot stop the panel scrolling.
    const onWheel = (event: WheelEvent) => {
      const point = pagePoint(event.clientX, event.clientY, false);
      if (!point) return;
      event.preventDefault();
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE_PX : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? (viewportRef.current?.height ?? 0) : 1;
      queueWheel(point, event.deltaX * unit, event.deltaY * unit, previewStreamModifiers(event));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [canvasRef, viewportRef, pagePoint, queueWheel]);

  useEffect(() => () => {
    if (inputFrameRef.current !== null) cancelAnimationFrame(inputFrameRef.current);
  }, []);

  const onPointer = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!operable(controlRef.current)) return;
    const { type, pointerId, clientX, clientY } = event;
    const cancelled = type === "pointercancel";
    const touch = touchRef.current;
    if (cancelled && touch?.pointerId === pointerId) {
      touchRef.current = null;
      return;
    }
    if (event.pointerType === "touch" && !cancelled) {
      const point = pagePoint(clientX, clientY, type === "pointermove");
      if (type === "pointerdown") {
        if (!event.isPrimary) return;
        touchRef.current = { pointerId, startX: clientX, startY: clientY, lastX: clientX, lastY: clientY, panning: false };
        return;
      }
      if (!touch || touch.pointerId !== pointerId) return;
      if (type === "pointermove") {
        if (!touch.panning && Math.hypot(clientX - touch.startX, clientY - touch.startY) < TAP_SLOP_PX) return;
        touch.panning = true;
        if (point) queueWheel(point, (touch.lastX - clientX) * point.scale, (touch.lastY - clientY) * point.scale, 0);
        touch.lastX = clientX;
        touch.lastY = clientY;
        return;
      }
      touchRef.current = null;
      if (touch.panning || !point) return;
      flushInput();
      const clickCount = countClick("left", clientX, clientY, event.timeStamp);
      const at = { x: point.x, y: point.y, modifiers: 0 };
      send({ type: "mouse", action: "move", ...at, button: "none", buttons: 0, clickCount: 0 });
      send({ type: "mouse", action: "down", ...at, button: "left", buttons: 1, clickCount });
      send({ type: "mouse", action: "up", ...at, button: "left", buttons: 0, clickCount });
      return;
    }
    const previous = mouseButtonsRef.current;
    if ((cancelled || type === "pointerup") && previous === 0) return;
    if (cancelled || type === "pointerup") mouseButtonsRef.current = cancelled ? 0 : event.buttons & 7;
    const point = pagePoint(clientX, clientY, type !== "pointerdown" && (cancelled || type === "pointerup" || previous !== 0 || event.buttons !== 0));
    if (!point) return;
    const at = { x: point.x, y: point.y, modifiers: previewStreamModifiers(event) };
    const mouse = (action: "down" | "up", button: PreviewStreamMouseButton, buttons: number) => {
      if (action === "down") mouseClicksRef.current[button] = countClick(button, clientX, clientY, event.timeStamp);
      send({ type: "mouse", action, ...at, button, buttons, clickCount: mouseClicksRef.current[button] });
    };
    if (type === "pointerdown") {
      onPress();
      event.currentTarget.setPointerCapture(pointerId);
      flushInput();
      mouseButtonsRef.current = event.buttons & 7;
      mouse("down", buttonOf(event.button), event.buttons);
    } else if (type === "pointerup") {
      flushInput();
      mouse("up", buttonOf(event.button), event.buttons);
    } else {
      const next = cancelled ? 0 : event.buttons & 7;
      const changed = previous ^ next;
      if (previous !== 0 && changed !== 0) {
        flushInput();
        let buttons = previous;
        for (const bit of [1, 2, 4]) {
          if (!(changed & bit)) continue;
          buttons ^= bit;
          mouse(next & bit ? "down" : "up", pressedButtonOf(bit), buttons);
        }
        mouseButtonsRef.current = next;
      }
      if (cancelled) return;
      pendingMoveRef.current = { type: "mouse", action: "move", ...at, button: pressedButtonOf(event.buttons), buttons: event.buttons, clickCount: 0 };
      scheduleFlush();
    }
  };

  return { onPointer, letGo };
}
