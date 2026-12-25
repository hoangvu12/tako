// Adapted from pingdotgg/t3code@00cdceb1 apps/web/src/browser/ServerBrowserSurface.tsx, MIT License, Copyright (c)
// 2026 T3 Tools Inc. (full text in third_party/t3-code/LICENSE); modified: Tako's UI, page input goes through the
// panel's control rules so the first press takes the browser, and Shift+Escape returns to the address bar.
import { Loader2, X } from "../../icons";
import {
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

import { t } from "@/lib/i18n";
import {
  createPreviewFramePainter,
  previewStreamModifiers,
  type PreviewStreamControl,
  type PreviewStreamEvents,
  type PreviewStreamInput,
  type PreviewStreamMouseButton,
  type PreviewStreamViewport,
} from "@/lib/browser-stream-client";
import type { LiveStreamClient } from "@/lib/browser-stream-v1";
import { copyText } from "@/lib/copy-text";

export interface StreamSurfaceHandle {
  /** The canvas once it shows a frame, to seed picture in picture. */
  readonly canvas: () => HTMLCanvasElement | null;
  readonly viewport: () => PreviewStreamViewport | null;
  readonly focusPage: () => void;
  readonly showNotice: (message: string) => void;
}

export type SurfaceConnect = (size: { width: number; height: number }, events: PreviewStreamEvents) => LiveStreamClient;

const RESIZE_THROTTLE_MS = 150;
// Kept in the input so soft keyboards have something to delete: Android reports Backspace only as a deletion of
// text, not as a key.
const INPUT_SENTINEL = "​";
const BACKSPACE = { key: "Backspace", code: "Backspace", keyCode: 8 } as const;
const DELETE = { key: "Delete", code: "Delete", keyCode: 46 } as const;
const TAP_SLOP_PX = 8;
const MULTI_CLICK_MS = 500;
const MULTI_CLICK_SLOP_PX = 4;
const WHEEL_LINE_PX = 16;
const NOTICE_LIMIT = 3;
const ERROR_NOTICE_MS = 6_000;

type MouseInput = Extract<PreviewStreamInput, { type: "mouse" }>;
type WheelInput = Extract<PreviewStreamInput, { type: "wheel" }>;

interface PagePoint {
  readonly x: number;
  readonly y: number;
  /** Page CSS px per client px. */
  readonly scale: number;
}

interface TouchGesture {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  lastX: number;
  lastY: number;
  panning: boolean;
}

type NoticeInput =
  | { kind: "clipboard"; text: string }
  | { kind: "error"; message: string };
type Notice = NoticeInput & { id: number };

const buttonOf = (button: number): PreviewStreamMouseButton =>
  button === 0 ? "left" : button === 1 ? "middle" : button === 2 ? "right" : "none";

const pressedButtonOf = (buttons: number): PreviewStreamMouseButton =>
  buttons & 1 ? "left" : buttons & 2 ? "right" : buttons & 4 ? "middle" : "none";

/** A viewer that may act, unless another viewer holds the browser; its first press takes it. */
const PLAIN_KEY = /^(?:Key([A-Z])|Digit([0-9]))$/;
/** A key pressed with AltGr, which Chrome on Windows reports as Ctrl+Alt: it makes a character of the layout's (a Ctrl+Alt
 * shortcut on a letter or digit still reads as that letter or digit). */
export function isAltGraph(event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "altKey" | "metaKey">): boolean {
  if (!event.ctrlKey || !event.altKey || event.metaKey || [...event.key].length !== 1) return false;
  const plain = PLAIN_KEY.exec(event.code);
  return !plain || (plain[1] ?? plain[2])!.toLowerCase() !== event.key.toLowerCase();
}

export const operable = (control: PreviewStreamControl | null): boolean =>
  control !== null && control.canOperate && control.controller !== "another-viewer";

/** How a frame of `canvas` px sits in a box of `box` px: scaled to fit and centred, as `object-contain` draws it. */
export function letterbox(box: { width: number; height: number }, canvas: { width: number; height: number }) {
  const fit = Math.min(box.width / canvas.width, box.height / canvas.height);
  const width = canvas.width * fit;
  const height = canvas.height * fit;
  return { width, height, left: (box.width - width) / 2, top: (box.height - height) / 2 };
}

/** A client point in the box as a page point in CSS px, or null outside the picture (unless clamped). */
export function mapToPage(
  rect: { left: number; top: number; width: number; height: number },
  canvas: { width: number; height: number },
  viewport: PreviewStreamViewport,
  clientX: number,
  clientY: number,
  clamp: boolean,
): PagePoint | null {
  const shown = letterbox(rect, canvas);
  if (!(shown.width > 0 && shown.height > 0)) return null;
  const scale = viewport.width / shown.width;
  const x = (clientX - rect.left - shown.left) * scale;
  const y = (clientY - rect.top - shown.top) * (viewport.height / shown.height);
  const inside = x >= 0 && y >= 0 && x <= viewport.width && y <= viewport.height;
  if (!inside && !clamp) return null;
  return { x: Math.min(Math.max(x, 0), viewport.width), y: Math.min(Math.max(y, 0), viewport.height), scale };
}

export function StreamSurface(props: {
  readonly connect: SurfaceConnect;
  /** Page input and toolbar commands, through the panel's control rules. */
  readonly input: (input: PreviewStreamInput) => void;
  readonly label?: string;
  readonly onClient?: (client: LiveStreamClient | null) => void;
  readonly onControl?: (control: PreviewStreamControl | null) => void;
  readonly onMessage?: (message: Readonly<Record<string, unknown>>) => void;
  /** True for a notice the view answers itself (a step it took on its own), which is never shown as an error. */
  readonly quietNotice?: (message: string) => boolean;
  readonly onConnectedChange?: (connected: boolean) => void;
  readonly onFirstFrame?: () => void;
  readonly onViewport?: (viewport: PreviewStreamViewport) => void;
  readonly onGone?: (refusal?: string) => void;
  /** Keep the remote browser at a fixed desktop viewport (e.g. 1280x800) instead of matching the container's phone size. */
  readonly fixedViewport?: { readonly width: number; readonly height: number };
  /** Overrides default clipboard handling when the server sends copied text back. */
  readonly onClipboard?: (text: string) => void;
  /** Hide the built-in connecting spinner when an outer viewer renders its own connecting screen. */
  readonly suppressConnectingSpinner?: boolean;
  readonly className?: string;
  readonly ref?: Ref<StreamSurfaceHandle>;
}) {
  const { connect, ref } = props;
  const propsRef = useRef(props);
  propsRef.current = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const keySentRef = useRef(false);
  const clientRef = useRef<LiveStreamClient | null>(null);
  const viewportRef = useRef<PreviewStreamViewport | null>(null);
  const sizeRef = useRef<{ width: number; height: number } | null>(null);
  const hasFrameRef = useRef(false);
  const controlRef = useRef<PreviewStreamControl | null>(null);
  const [control, setControl] = useState<PreviewStreamControl | null>(null);
  const [connected, setConnected] = useState(false);
  const [painted, setPainted] = useState(false);
  const [promptText, setPromptText] = useState("");
  const [notices, setNotices] = useState<Notice[]>([]);
  const noticeId = useRef(0);
  const pendingMoveRef = useRef<MouseInput | null>(null);
  const pendingWheelRef = useRef<WheelInput | null>(null);
  const inputFrameRef = useRef<number | null>(null);
  const mouseButtonsRef = useRef(0);
  const mouseClicksRef = useRef({ left: 1, middle: 1, right: 1, none: 1 });
  const lastClickRef = useRef<{ button: PreviewStreamMouseButton; time: number; x: number; y: number; count: number } | null>(null);
  const touchRef = useRef<TouchGesture | null>(null);
  const [sized, setSized] = useState(false);

  const dismiss = useCallback((id: number) => setNotices((current) => current.filter((notice) => notice.id !== id)), []);
  const notify = useCallback((notice: NoticeInput) => {
    const id = ++noticeId.current;
    setNotices((current) => [...current.slice(-(NOTICE_LIMIT - 1)), { ...notice, id }]);
    if (notice.kind === "error") setTimeout(() => dismiss(id), ERROR_NOTICE_MS);
  }, [dismiss]);

  const send = useCallback((message: PreviewStreamInput) => {
    propsRef.current.input(message);
  }, []);

  const clearInput = useCallback(() => {
    if (inputFrameRef.current !== null) cancelAnimationFrame(inputFrameRef.current);
    inputFrameRef.current = null;
    pendingMoveRef.current = pendingWheelRef.current = null;
    mouseButtonsRef.current = 0;
    mouseClicksRef.current = { left: 1, middle: 1, right: 1, none: 1 };
    lastClickRef.current = null;
    touchRef.current = null;
    keySentRef.current = false;
    if (inputRef.current) inputRef.current.value = INPUT_SENTINEL;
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

  // Coalesce moves and wheel deltas to one message each per animation frame.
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
  }, []);

  const countClick = (button: PreviewStreamMouseButton, x: number, y: number, time: number) => {
    const last = lastClickRef.current;
    const count = last && last.button === button && time - last.time < MULTI_CLICK_MS && Math.hypot(x - last.x, y - last.y) < MULTI_CLICK_SLOP_PX ? last.count + 1 : 1;
    lastClickRef.current = { button, time, x, y, count };
    return count;
  };

  const focusInput = () => inputRef.current?.focus({ preventScroll: true });

  useImperativeHandle(ref, () => ({
    canvas: () => (hasFrameRef.current ? canvasRef.current : null),
    viewport: () => viewportRef.current,
    focusPage: focusInput,
    showNotice: (message) => notify({ kind: "error", message }),
  }), [notify]);

  useEffect(() => {
    const element = canvasRef.current?.parentElement;
    if (!element || typeof ResizeObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const measure = () => {
      timer = null;
      const rect = element.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const fixed = propsRef.current.fixedViewport;
      const size = fixed ? { width: fixed.width, height: fixed.height } : { width: Math.round(rect.width), height: Math.round(rect.height) };
      const previous = sizeRef.current;
      if (previous?.width === size.width && previous.height === size.height) return;
      sizeRef.current = size;
      if (previous === null) setSized(true);
      else clientRef.current?.send({ type: "resize", ...size });
    };
    const observer = new ResizeObserver(() => {
      // A pending measure reads the latest size when it fires, so a drag resizes the page at most every
      // RESIZE_THROTTLE_MS and still ends on the final size.
      if (timer !== null) return;
      timer = setTimeout(measure, sizeRef.current === null ? 0 : RESIZE_THROTTLE_MS);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      if (timer !== null) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const size = sizeRef.current;
    if (!sized || !canvas || !size) return;
    hasFrameRef.current = false;
    setPainted(false);
    const painter = createPreviewFramePainter(canvas, () => {
      if (hasFrameRef.current) return;
      hasFrameRef.current = true;
      setPainted(true);
      propsRef.current.onFirstFrame?.();
    });
    const setControlState = (next: PreviewStreamControl | null) => {
      const previous = controlRef.current;
      controlRef.current = next;
      setControl(next);
      propsRef.current.onControl?.(next);
      if (next?.dialog?.message !== previous?.dialog?.message || next?.dialog?.defaultValue !== previous?.dialog?.defaultValue) setPromptText(next?.dialog?.defaultValue ?? "");
      if (next?.controller === "you" && previous?.controller !== "you" && sizeRef.current) {
        clientRef.current?.send({ type: "resize", ...sizeRef.current });
      }
      if (!operable(next)) {
        clearInput();
        inputRef.current?.blur();
      }
    };
    const client = connect(
      size,
      {
        onFrame: (frame) => painter.paint(frame),
        // A device may refuse a write that arrives after the key press; the notice's Copy button is a fresh gesture.
        onClipboard: (text) => {
          if (propsRef.current.onClipboard) {
            propsRef.current.onClipboard(text);
            return;
          }
          void copyText(text).then((result) => { if (result === "failed") notify({ kind: "clipboard", text }); });
        },
        onViewport: (viewport) => {
          viewportRef.current = viewport;
          propsRef.current.onViewport?.(viewport);
        },
        onControl: setControlState,
        onMessage: (message) => {
          if (message.type === "notice" && typeof message.message === "string" && !propsRef.current.quietNotice?.(message.message)) {
            notify({ kind: "error", message: message.message });
          }
          propsRef.current.onMessage?.(message);
        },
        onConnectedChange: (next) => {
          setConnected(next);
          propsRef.current.onConnectedChange?.(next);
          if (next) return;
          hasFrameRef.current = false;
          setPainted(false);
          setControlState(null);
        },
        onGone: (refusal) => propsRef.current.onGone?.(refusal),
      },
    );
    clientRef.current = client;
    propsRef.current.onClient?.(client);
    return () => {
      painter.stop();
      client.stop();
      if (clientRef.current === client) clientRef.current = null;
      propsRef.current.onClient?.(null);
      setControlState(null);
      setConnected(false);
      clearInput();
    };
  }, [clearInput, connect, notify, sized]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Registered natively: React's wheel listener is passive and cannot stop the panel scrolling.
    const onWheel = (event: WheelEvent) => {
      const point = pagePoint(event.clientX, event.clientY, false);
      if (!point) return;
      event.preventDefault();
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE_PX : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? (viewportRef.current?.height ?? 0) : 1;
      queueWheel(point, event.deltaX * unit, event.deltaY * unit, previewStreamModifiers(event));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [pagePoint, queueWheel]);

  useEffect(() => () => {
    if (inputFrameRef.current !== null) cancelAnimationFrame(inputFrameRef.current);
  }, []);

  const handlePointer = (event: PointerEvent<HTMLCanvasElement>) => {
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
      focusInput();
      event.currentTarget.setPointerCapture(pointerId);
      flushInput();
      mouseButtonsRef.current = event.buttons & 7;
      mouse("down", buttonOf(event.button), event.buttons);
    } else if (type === "pointerup") {
      flushInput();
      mouse("up", buttonOf(event.button), event.buttons);
    } else {
      // Chords arrive as pointermove. Cancellation releases every held button.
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

  const resetInput = (textarea: HTMLTextAreaElement) => {
    keySentRef.current = false;
    textarea.value = INPUT_SENTINEL;
    textarea.setSelectionRange(INPUT_SENTINEL.length, INPUT_SENTINEL.length);
  };

  const sendKeyPress = (key: typeof BACKSPACE | typeof DELETE) => {
    send({ type: "key", action: "down", ...key, modifiers: 0 });
    send({ type: "key", action: "up", ...key, modifiers: 0 });
  };

  const handleKey = (action: "down" | "up", event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!operable(controlRef.current)) return;
    keySentRef.current = false;
    // IME and soft keyboards deliver text through composition and input events.
    if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key === "Process" || event.key === "Unidentified") return;
    // Keep plain Escape and Tab in the page; Shift+Escape returns to the app.
    if (event.key === "Escape" && event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      if (action === "down") event.currentTarget.blur();
      return;
    }
    // Windows reports AltGr as Ctrl+Alt: with it the key is the character it makes (@, €, { on most non-US layouts),
    // not a Ctrl+Alt shortcut for the page
    const altGraph = isAltGraph(event);
    const shortcut = (event.ctrlKey || event.metaKey) && !altGraph;
    // Paste arrives as a paste event carrying this device's clipboard. Copy and cut run in the page, which sends the
    // copied text back. Shift+Insert is the same paste.
    if (shortcut && event.key.toLowerCase() === "v") return;
    if (event.shiftKey && event.key === "Insert") return;
    // Enter carries "\r" like Puppeteer's key table, so forms submit and textareas break lines.
    const text = shortcut ? undefined : [...event.key].length === 1 ? event.key : event.key === "Enter" ? "\r" : undefined;
    const modifiers = altGraph ? previewStreamModifiers({ altKey: false, ctrlKey: false, metaKey: false, shiftKey: event.shiftKey }) : previewStreamModifiers(event);
    send({ type: "key", action, key: event.key, code: event.code, keyCode: event.keyCode, ...(action === "down" && text !== undefined ? { text } : {}), modifiers });
    // Some Android keyboards edit the textarea even when keydown is prevented.
    keySentRef.current = action === "down" && !shortcut && (text !== undefined || event.key === "Backspace" || event.key === "Delete");
    // Shortcuts stay with the app (copy, paste, keybindings); other keys belong to the page.
    if (shortcut) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const handleInput = (event: FormEvent<HTMLTextAreaElement>) => {
    const native = event.nativeEvent;
    if (native instanceof InputEvent && native.isComposing) return;
    const textarea = event.currentTarget;
    const inputType = native instanceof InputEvent ? native.inputType : "";
    if (keySentRef.current) keySentRef.current = false;
    else if (inputType === "deleteContentBackward") sendKeyPress(BACKSPACE);
    else if (inputType === "deleteContentForward") sendKeyPress(DELETE);
    else {
      const text = textarea.value.replace(/^​/, "");
      if (text) send({ type: "text", text });
    }
    resetInput(textarea);
  };

  const direct = (message: PreviewStreamInput) => clientRef.current?.send(message);
  const you = control?.controller === "you";

  return (
    <div className={`relative flex min-h-0 flex-1 flex-col overflow-hidden ${props.className ?? ""}`} data-browser-surface>
      <div className="relative min-h-0 flex-1">
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="block size-full touch-none object-contain"
          style={{ cursor: operable(control) ? "default" : "not-allowed" }}
          onPointerDown={handlePointer}
          onPointerMove={handlePointer}
          onPointerUp={handlePointer}
          onPointerCancel={handlePointer}
          // Keeps focus in the page input below and stops native text selection.
          onMouseDown={(event) => event.preventDefault()}
          onContextMenu={(event) => event.preventDefault()}
        />
        {/* Focus target for page keyboard input. Pinned top-left so focusing it never scrolls the surface; 16px keeps
          iOS from zooming the app on focus. */}
        <textarea
          ref={inputRef}
          aria-label={props.label ?? t("browser.stream.page")}
          aria-description={t("browser.stream.keysHint")}
          aria-keyshortcuts="Shift+Escape"
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={!operable(control)}
          defaultValue={INPUT_SENTINEL}
          // The caret must sit after the sentinel for a deletion to have something to delete.
          onFocus={(event) => resetInput(event.currentTarget)}
          className="sr-only left-0 top-0 text-base"
          onKeyDown={(event) => handleKey("down", event)}
          onKeyUp={(event) => handleKey("up", event)}
          onInput={handleInput}
          onCompositionEnd={(event) => {
            const text = event.data.replace(/^​/, "");
            if (text) send({ type: "text", text });
            resetInput(event.currentTarget);
          }}
          // Copying the input would put its sentinel on this device's clipboard.
          onCopy={(event) => event.preventDefault()}
          onCut={(event) => event.preventDefault()}
          onPaste={(event) => {
            event.preventDefault();
            const text = event.clipboardData.getData("text/plain");
            if (text) send({ type: "text", text });
          }}
        />
        {connected && !painted && !props.suppressConnectingSpinner ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-ink-secondary" aria-hidden="true"><Loader2 size={22} className="animate-spin" /></div>
        ) : null}
        {control?.dialog && control.controller !== "another-viewer" ? (
          <div className="absolute inset-x-3 top-3 z-20 mx-auto flex max-w-sm flex-col gap-2 rounded-xl border border-transparent bg-card p-3 text-ink shadow-xl" role="dialog" aria-label={t("browser.stream.dialog")}>
            <p className="break-words text-[13px]">{control.dialog.message}</p>
            {you ? (
              <>
                {control.dialog.type === "prompt" ? <input aria-label={t("browser.stream.dialogResponse")} value={promptText} onChange={(event) => setPromptText(event.target.value)} className="rounded-lg bg-inset px-3 py-2 text-[13px] outline-none focus:ring-1 focus:ring-focus" /> : null}
                <div className="flex justify-end gap-2">
                  <button type="button" className="rounded-lg px-3 py-1.5 text-[12px] text-ink-secondary hover:bg-inset" onClick={() => direct({ type: "dialog", accept: false })}>{t("chat.error.dismiss")}</button>
                  <button type="button" className="rounded-lg bg-accent px-3 py-1.5 text-[12px] text-accent-ink" onClick={() => direct({ type: "dialog", accept: true, ...(control.dialog?.type === "prompt" ? { promptText } : {}) })}>{t("browser.stream.accept")}</button>
                </div>
              </>
            ) : <p className="text-[12px] text-ink-secondary">{t("browser.stream.takeToRespond")}</p>}
          </div>
        ) : null}
        {notices.length ? (
          <div className="absolute inset-x-3 bottom-3 z-20 flex flex-col items-center gap-2" role="status">
            {notices.map((notice) => (
              <div key={notice.id} className="flex max-w-full items-center gap-2 rounded-xl border border-transparent bg-card px-3 py-2 text-[12px] text-ink shadow-lg">
                {notice.kind === "clipboard" ? (
                  <>
                    <span className="min-w-0 truncate">{t("browser.stream.copiedText")}</span>
                    <button type="button" className="shrink-0 rounded-md bg-accent px-2 py-0.5 text-accent-ink" onClick={() => { void copyText(notice.text); dismiss(notice.id); }}>{t("engineSetup.copy")}</button>
                  </>
                ) : <span role="alert" className="min-w-0 text-danger">{notice.message}</span>}
                <button type="button" aria-label={t("chat.error.dismiss")} className="shrink-0 rounded-md p-0.5 text-ink-secondary hover:bg-inset" onClick={() => dismiss(notice.id)}><X size={12} /></button>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
