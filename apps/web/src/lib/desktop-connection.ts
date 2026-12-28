import RFB from "@novnc/novnc";
import { DESKTOP_VIEWER_TARGET } from "../../../../packages/shared/desktop-viewer";
import { directScreenWanted, openDirectScreen, type DirectScreen } from "./screen-direct";
import { noteScreen, trail } from "./trail";

export interface DesktopConnectionEvents {
  connected(): void;
  disconnected(): void;
  resize?(width: number, height: number): void;
  clipboard?(text: string): void;
}

export class DesktopUnreachable extends Error {
  readonly invalid: boolean;
  constructor(invalid = false) {
    super(invalid ? "invalid desktop link" : "desktop unreachable");
    this.invalid = invalid;
  }
}

/** Security: only pixels, input and clipboard text cross the desktop's boundary. The desktop never supplies page code. */
export async function connectDesktop(screen: HTMLElement, target: string, options: {
  threadId?: string | null;
  signal: AbortSignal;
  viewOnly?: boolean;
  wake?: boolean;
  events: DesktopConnectionEvents;
}): Promise<RFB> {
  if (!DESKTOP_VIEWER_TARGET.test(target)) throw new DesktopUnreachable(true);
  const { signal: cancelled, events } = options;
  const signal = AbortSignal.any([cancelled, AbortSignal.timeout(options.wake ? 75_000 : 30_000)]);
  let config: { password?: string | null } | undefined;
  const joinQuery = new URLSearchParams({ viewer: "proxy", ...(options.wake ? { wake: "1" } : {}), ...(options.threadId ? { threadId: options.threadId } : {}) });
  const joined = await fetch(`/api/bots/${target.slice(4)}/computer/join?${joinQuery}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: "{}", signal,
  });
  if (!joined.ok) throw new DesktopUnreachable();
  const result = await joined.json();
  if (result?.viewer && (result.viewer.password === null || typeof result.viewer.password === "string")) config = result.viewer;
  const path = `/api/desktop-viewer/${target}`;
  const query = options.threadId ? `?${new URLSearchParams({ threadId: options.threadId })}` : "";
  if (!config) {
    const response = await fetch(`${path}${query}`, { signal, credentials: "same-origin", cache: "no-store" });
    if (!response.ok) throw new DesktopUnreachable();
    config = await response.json();
  }
  cancelled.throwIfAborted();
  const socketQuery = `?${new URLSearchParams({ ...(options.threadId ? { threadId: options.threadId } : {}), rfb: "server" })}`;
  let direct: Extract<DirectScreen, { channel: RTCDataChannel }> | undefined;
  let fallback: string | undefined;
  if (directScreenWanted(location.hostname)) {
    const attempt = await openDirectScreen(`${path}/direct${socketQuery}`, { signal });
    cancelled.throwIfAborted();
    if ("channel" in attempt) direct = attempt;
    else fallback = attempt.fallback;
  }
  const websocket = new URL(`${path}/websockify${socketQuery}`, location.href);
  websocket.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  if (fallback) websocket.searchParams.set("direct", fallback);
  const screenPath = direct ? direct.path ?? "direct" : "websocket";
  const openedAt = performance.now();
  noteScreen(screenPath, fallback);
  trail("desktop.stream.start", { bot: target.slice(4), path: screenPath, ...(fallback ? { fallback } : {}), viewOnly: options.viewOnly === true });
  const client = new RFB(screen, direct?.channel ?? websocket.href, {
    credentials: { password: config?.password ?? "", username: "", target: "" },
  });
  hideDesktopPointer(client);
  client.viewOnly = true;
  client.focusOnClick = false;
  client.scaleViewport = true;
  client.background = "transparent";
  let ended = false;
  let decoded = false;
  let frameCheck: ReturnType<typeof setTimeout> | undefined;
  const deadline = setTimeout(() => { client.disconnect(); end(); }, 15_000);
  let endTrailed = false;
  const trailEnd = (reason: string) => {
    if (endTrailed) return;
    endTrailed = true;
    trail("desktop.stream.end", { path: screenPath, reason, ms: Math.round(performance.now() - openedAt), sawPicture: decoded });
  };
  cancelled.addEventListener("abort", () => trailEnd("closed"), { once: true });
  function end() {
    clearTimeout(deadline);
    clearTimeout(frameCheck);
    trailEnd(decoded ? "dropped" : "no-picture");
    if (ended || cancelled.aborted) return;
    ended = true;
    cancelled.removeEventListener("abort", abort);
    events.disconnected();
  }
  const abort = () => { clearTimeout(deadline); clearTimeout(frameCheck); client.disconnect(); };
  cancelled.addEventListener("abort", abort, { once: true });
  const showFirstFrame = () => {
    if (cancelled.aborted || ended || decoded) return;
    try {
      const canvas = screen.querySelector("canvas");
      // noVNC 1.7 leaves its visible canvas transparent until a decoded framebuffer update is painted.
      if (canvas?.width && canvas.height && canvas.getContext("2d")?.getImageData(0, 0, 1, 1).data[3]) {
        decoded = true;
        clearTimeout(deadline);
        client.viewOnly = options.viewOnly === true;
        client.focusOnClick = !client.viewOnly;
        trail("desktop.stream.picture", { path: screenPath, ms: Math.round(performance.now() - openedAt) });
        events.connected();
      } else frameCheck = setTimeout(showFirstFrame, 32);
    } catch {
      client.disconnect();
      end();
    }
  };
  client.addEventListener("connect", showFirstFrame);
  client.addEventListener("disconnect", end);
  client.addEventListener("desktopresize", (event) => {
    if (!cancelled.aborted && !ended && event.detail.width > 0 && event.detail.height > 0) {
      events.resize?.(event.detail.width, event.detail.height);
    }
  });
  client.addEventListener("clipboard", (event) => {
    if (!cancelled.aborted && !ended) events.clipboard?.(event.detail.text);
  });
  return client;
}

type DrawsPointer = { _cursor?: { change?: unknown; clear?: unknown } };

/** noVNC 1.7 has no public switch for the desktop's own pointer. */
export function hideDesktopPointer(client: RFB): void {
  const cursor = (client as unknown as DrawsPointer)._cursor;
  if (!cursor) return;
  cursor.change = () => {};
  cursor.clear = () => {};
}

const XK_SHIFT_L = 0xffe1;
const XK_CONTROL_L = 0xffe3;
const XK_INSERT = 0xff63;
const XK_C = 0x0063;
type HeldKeys = { _keyboard?: { _keyDownList?: Record<string, number>; _sendKeyEvent?(keysym: number, code: string, down: boolean): void } };

export function isPasteShortcut(event: Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey">, mac: boolean): boolean {
  if (event.altKey || !(event.code === "KeyV" || event.key.toLowerCase() === "v")) return false;
  return mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

/** Shift+Insert is the one paste key that Linux text fields, browsers and terminals all answer. */
export function pasteOnDesktop(client: RFB, text: string): void {
  if (!text || client.viewOnly) return;
  // noVNC 1.7 has no public way to release held keys without also dropping input
  const keyboard = (client as unknown as HeldKeys)._keyboard;
  const held = keyboard?._keyDownList;
  if (held && keyboard?._sendKeyEvent) for (const code of Object.keys(held)) keyboard._sendKeyEvent(held[code]!, code, false);
  client.clipboardPasteFrom(text);
  client.sendKey(XK_SHIFT_L, "ShiftLeft", true);
  client.sendKey(XK_INSERT, "Insert", true);
  client.sendKey(XK_INSERT, "Insert", false);
  client.sendKey(XK_SHIFT_L, "ShiftLeft", false);
}

export function copyFromDesktop(client: RFB): void {
  if (client.viewOnly) return;
  client.sendKey(XK_CONTROL_L, "ControlLeft", true);
  client.sendKey(XK_C, "KeyC", true);
  client.sendKey(XK_C, "KeyC", false);
  client.sendKey(XK_CONTROL_L, "ControlLeft", false);
}

export function typeOnDesktop(client: RFB, text: string): void {
  for (const char of text) {
    const code = char.codePointAt(0)!;
    client.sendKey(code === 10 ? 0xff0d : code === 9 ? 0xff09 : code <= 255 ? code : 0x01000000 | code, null);
  }
}

type SendsPointer = { _sock?: unknown; _rfbConnectionState?: string; _fbWidth?: number; _fbHeight?: number };
type PointerMessages = { messages?: { pointerEvent?(sock: unknown, x: number, y: number, mask: number): void } };

export function desktopSize(client: RFB): { width: number; height: number } | null {
  const { _fbWidth: width, _fbHeight: height } = client as unknown as SendsPointer;
  return width && height ? { width, height } : null;
}

/** noVNC 1.7 sends pointer events only from its canvas's own handlers, which take element coordinates. */
export function pointerOnDesktop(client: RFB, x: number, y: number, mask: number): void {
  const internals = client as unknown as SendsPointer;
  const send = (RFB as unknown as PointerMessages).messages?.pointerEvent;
  if (client.viewOnly || internals._rfbConnectionState !== "connected" || !internals._sock || !send) return;
  const maxX = internals._fbWidth && internals._fbWidth > 0 ? internals._fbWidth - 1 : null;
  const maxY = internals._fbHeight && internals._fbHeight > 0 ? internals._fbHeight - 1 : null;
  const rx = maxX !== null ? Math.min(maxX, Math.max(0, Math.round(x))) : Math.round(x);
  const ry = maxY !== null ? Math.min(maxY, Math.max(0, Math.round(y))) : Math.round(y);
  send(internals._sock, rx, ry, mask);
}
