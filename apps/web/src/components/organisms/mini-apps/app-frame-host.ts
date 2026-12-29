import type { AppDocument } from "../../../../../../packages/shared/app";
import { readPageSignal } from "../../../../../../packages/shared/app-frame/page-signals";
import { APP_FRAME_LIMITS, createAppBridge, type AppBridgeAdapter, type AppHostContext } from "../../../../../../packages/shared/app-frame/bridge";

export const APP_FRAME_SANDBOX = "allow-scripts allow-forms";

const TAB_ENTRY_MS = 1_000;
const POINTER_NEAR_FRAME_PX = 40;
const ACTIVATION_MS = 5_000;

export interface AppEngagement {
  engaged(): boolean;
  dispose(): void;
}

/** Security: focus counts only right after the pointer or Tab came to the frame, so a frame cannot focus itself into being engaged.
 * Chrome isolates sandboxed frames and sends the page no pointer events once the pointer is inside one.
 * A press inside any frame activates the page around it too (HTML, "activation notification"), so activation counts only when no press elsewhere was seen while it lasts.
 * Chromium also states on a message whether its sender was pressed (`includeUserActivation`), which a frame cannot forge, so that alone is enough. */
export function trackAppEngagement(iframe: HTMLIFrameElement): AppEngagement {
  const doc = iframe.ownerDocument;
  const win = doc.defaultView;
  let over = false;
  let last: { x: number; y: number } | null = null;
  let tabAt = -Infinity;
  let entered = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    timer = undefined;
    if (doc.activeElement !== iframe) return;
    if (entered) return;
    entered = over || near() || Date.now() - tabAt <= TAB_ENTRY_MS;
  };
  const near = () => {
    if (!last) return false;
    const box = iframe.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return false;
    return last.x >= box.left - POINTER_NEAR_FRAME_PX && last.x <= box.right + POINTER_NEAR_FRAME_PX && last.y >= box.top - POINTER_NEAR_FRAME_PX && last.y <= box.bottom + POINTER_NEAR_FRAME_PX;
  };
  const checkOnceFocusSettled = () => {
    if (timer === undefined) timer = setTimeout(check, 0);
  };
  let pressedElsewhereAt = Date.now();
  const onPressElsewhere = () => { pressedElsewhereAt = Date.now(); };
  const onPointerDown = (event: PointerEvent) => { if (event.pointerType === "mouse") onPressElsewhere(); };
  const onFocusOut = (event: FocusEvent) => { if (event.target !== iframe && (event.target as Element).localName === "iframe") onPressElsewhere(); };
  const pressedInside = () => win?.navigator.userActivation?.isActive === true && Date.now() - pressedElsewhereAt > ACTIVATION_MS;
  const onEnter = () => { over = true; };
  const onLeave = () => { over = false; };
  const onKey = (event: KeyboardEvent) => { if (event.key === "Tab") tabAt = Date.now(); };
  const onMove = (event: PointerEvent) => { last = { x: event.clientX, y: event.clientY }; };
  const onGone = () => { last = null; };
  const onLeft = () => { entered = false; };
  iframe.addEventListener("pointerenter", onEnter);
  iframe.addEventListener("pointerleave", onLeave);
  iframe.addEventListener("focus", checkOnceFocusSettled);
  iframe.addEventListener("blur", onLeft);
  doc.addEventListener("keydown", onKey, true);
  doc.addEventListener("keydown", onPressElsewhere, true);
  doc.addEventListener("pointerdown", onPointerDown, true);
  doc.addEventListener("pointerup", onPressElsewhere, true);
  doc.addEventListener("focusout", onFocusOut, true);
  doc.addEventListener("pointermove", onMove, { capture: true, passive: true });
  doc.documentElement.addEventListener("mouseleave", onGone);
  win?.addEventListener("blur", checkOnceFocusSettled);
  win?.addEventListener("focus", onLeft);
  return {
    engaged: () => {
      if (doc.activeElement !== iframe) entered = false;
      return doc.activeElement === iframe && doc.hasFocus() && (entered || pressedInside());
    },
    dispose() {
      if (timer !== undefined) clearTimeout(timer);
      iframe.removeEventListener("pointerenter", onEnter);
      iframe.removeEventListener("pointerleave", onLeave);
      iframe.removeEventListener("focus", checkOnceFocusSettled);
      iframe.removeEventListener("blur", onLeft);
      doc.removeEventListener("keydown", onKey, true);
      doc.removeEventListener("keydown", onPressElsewhere, true);
      doc.removeEventListener("pointerdown", onPointerDown, true);
      doc.removeEventListener("pointerup", onPressElsewhere, true);
      doc.removeEventListener("focusout", onFocusOut, true);
      doc.removeEventListener("pointermove", onMove, { capture: true });
      doc.documentElement.removeEventListener("mouseleave", onGone);
      win?.removeEventListener("blur", checkOnceFocusSettled);
      win?.removeEventListener("focus", onLeft);
    },
  };
}

export type AppFrameAdapter = Omit<AppBridgeAdapter, "post" | "engaged" | "now"> & { background?(isOwn: boolean): void };

export interface AppFrameHostOptions {
  container: HTMLElement;
  doc: AppDocument;
  title: string;
  height: number;
  hostContext: AppHostContext;
  hostVersion: string;
  adapter: AppFrameAdapter;
  log?(params: unknown): void;
  fill?: boolean;
}

export interface AppFrameHost {
  readonly iframe: HTMLIFrameElement;
  engaged(): boolean;
  contextChanged(partial: AppHostContext): void;
  teardown(): Promise<void>;
  retire(): void;
  moveTo(place: HTMLElement | null): void;
}

const PARKED_ID = "tako-app-frames-leaving";

function parkingPlace(doc: Document): HTMLElement {
  const existing = doc.getElementById(PARKED_ID);
  if (existing) return existing;
  const place = doc.createElement("div");
  place.id = PARKED_ID;
  place.setAttribute("aria-hidden", "true");
  place.setAttribute("inert", "");
  Object.assign(place.style, { position: "fixed", left: "-100000px", top: "0", width: "0", height: "0", overflow: "hidden", pointerEvents: "none" });
  doc.body.appendChild(place);
  return place;
}

type MovableParent = HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void };

export function createAppIframe(doc: Document, title: string, height: number, theme?: "light" | "dark"): HTMLIFrameElement {
  const iframe = doc.createElement("iframe");
  iframe.setAttribute("sandbox", APP_FRAME_SANDBOX);
  iframe.setAttribute("referrerpolicy", "no-referrer");
  iframe.setAttribute("aria-label", title);
  iframe.setAttribute("data-app-frame", "");
  const style = iframe.style;
  style.display = "block";
  style.width = "100%";
  style.height = `${Math.max(APP_FRAME_LIMITS.minHeight, Math.round(height))}px`;
  style.border = "0";
  style.background = "transparent";
  // Chromium paints an opaque canvas behind a frame whose color scheme differs from its page's.
  if (theme) style.colorScheme = theme;
  return iframe;
}

export function mountAppFrame(options: AppFrameHostOptions): AppFrameHost {
  const { container, doc } = options;
  const ownerDocument = container.ownerDocument;
  const win = ownerDocument.defaultView;
  const iframe = createAppIframe(ownerDocument, options.title, options.height, options.hostContext.theme);
  if (options.fill) iframe.style.height = "100%";
  const engagement = trackAppEngagement(iframe);
  let gone = false;
  let leaving = false;
  let isElsewhere = false;
  let height = iframe.style.height;
  let senderPressed = false;
  const bridge = createAppBridge({
    doc,
    hostContext: options.hostContext,
    hostVersion: options.hostVersion,
    source: () => iframe.contentWindow,
    ...(options.log ? { log: options.log } : {}),
    adapter: {
      ...options.adapter,
      // A sandboxed frame has an opaque origin, which only "*" reaches.
      post: (message) => iframe.contentWindow?.postMessage(message, "*"),
      resize: (next) => {
        if (options.fill || isElsewhere) return;
        height = iframe.style.height = `${next}px`;
        if (!leaving) options.adapter.resize(next);
      },
      engaged: () => !leaving && (senderPressed || engagement.engaged()),
      now: () => Date.now(),
    },
  });
  const onMessage = (event: MessageEvent & { userActivation?: UserActivation | null }) => {
    const signal = readPageSignal(event, iframe.contentWindow);
    if (signal?.kind === "look") options.adapter.background?.(signal.hasOwnBackground);
    if (signal) return;
    senderPressed = event.userActivation?.isActive === true;
    bridge.handleMessage({ source: event.source, data: event.data });
    senderPressed = false;
  };
  win?.addEventListener("message", onMessage);
  iframe.srcdoc = doc.srcdoc;
  container.appendChild(iframe);

  const destroy = () => {
    if (gone) return;
    gone = true;
    win?.removeEventListener("message", onMessage);
    bridge.dispose();
    engagement.dispose();
    iframe.remove();
  };
  return {
    iframe,
    engaged: () => engagement.engaged(),
    contextChanged: (partial) => {
      if (gone) return;
      if (partial.theme) iframe.style.colorScheme = partial.theme;
      bridge.contextChanged(partial);
    },
    moveTo(place) {
      const to = (place ?? container) as MovableParent;
      if (gone || leaving || !to.isConnected) return;
      // Element.moveBefore (Chromium 133) keeps the page running; elsewhere a moved frame loads again.
      if (to.moveBefore) to.moveBefore(iframe, null);
      else to.appendChild(iframe);
      isElsewhere = place !== null;
      iframe.style.height = isElsewhere ? "100%" : height;
    },
    async teardown() {
      if (gone) return;
      await bridge.teardown();
      destroy();
    },
    retire() {
      if (gone || leaving) return;
      leaving = true;
      // Removing a frame unloads its page; Element.moveBefore (Chromium 133) keeps it running.
      const movable = typeof (ownerDocument.body as MovableParent | null)?.moveBefore === "function";
      const place = movable && bridge.initialized && iframe.isConnected ? parkingPlace(ownerDocument) as MovableParent : null;
      if (!place?.moveBefore) {
        void bridge.teardown();
        destroy();
        return;
      }
      iframe.style.width = `${Math.round(iframe.getBoundingClientRect().width) || 0}px`;
      place.moveBefore(iframe, null);
      void bridge.teardown().finally(destroy);
    },
  };
}
