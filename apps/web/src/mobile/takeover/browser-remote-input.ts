import type { RefObject } from "react";
import type { StreamSurfaceHandle } from "@/components/organisms/computers/StreamSurface";
import type { PreviewStreamInput, PreviewStreamMouseButton } from "@/lib/browser-stream-client";
import type { RemoteInput } from "../ScreenTrackpad";
import { WHEEL_MASK } from "../screen-trackpad";

const WHEEL_ALL = WHEEL_MASK.up | WHEEL_MASK.down | WHEEL_MASK.left | WHEEL_MASK.right;
const WHEEL_PX = 80;
const DOUBLE_CLICK_MS = 400;
const DOUBLE_CLICK_SLOP = 16;

const KEY_CODES: Record<string, { key: string; code: string; keyCode: number; text?: string }> = {
  Backspace: { key: "Backspace", code: "Backspace", keyCode: 8 },
  Enter: { key: "Enter", code: "Enter", keyCode: 13, text: "\r" },
  Tab: { key: "Tab", code: "Tab", keyCode: 9 },
  Escape: { key: "Escape", code: "Escape", keyCode: 27 },
  Delete: { key: "Delete", code: "Delete", keyCode: 46 },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", keyCode: 38 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", keyCode: 39 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40 },
  Home: { key: "Home", code: "Home", keyCode: 36 },
  End: { key: "End", code: "End", keyCode: 35 },
};

export function browserRemoteInput(surface: RefObject<StreamSurfaceHandle | null>, send: (input: PreviewStreamInput) => boolean): RemoteInput {
  let heldMask = 0;
  let lastClick: { button: PreviewStreamMouseButton; x: number; y: number; at: number; count: number } | null = null;
  return {
    size: () => {
      const vp = surface.current?.viewport();
      if (vp && vp.width > 0 && vp.height > 0) return { width: vp.width, height: vp.height };
      const canvas = surface.current?.canvas();
      return canvas?.width && canvas.height ? { width: canvas.width, height: canvas.height } : null;
    },
    pointer: (x, y, mask) => {
      const prev = heldMask;
      heldMask = mask;
      const raised = mask & ~prev;
      if (raised & WHEEL_ALL) {
        const deltaY = (raised & WHEEL_MASK.down ? WHEEL_PX : 0) - (raised & WHEEL_MASK.up ? WHEEL_PX : 0);
        const deltaX = (raised & WHEEL_MASK.right ? WHEEL_PX : 0) - (raised & WHEEL_MASK.left ? WHEEL_PX : 0);
        send({ type: "wheel", x, y, deltaX, deltaY, modifiers: 0 });
        return;
      }
      const prevButtons = ((prev & 1) ? 1 : 0) | ((prev & 4) ? 2 : 0);
      const nextButtons = ((mask & 1) ? 1 : 0) | ((mask & 4) ? 2 : 0);
      if ((prev & WHEEL_ALL) && !(mask & WHEEL_ALL) && prevButtons === nextButtons) return;
      if (prevButtons !== nextButtons) {
        const diff = prevButtons ^ nextButtons;
        const button: PreviewStreamMouseButton = diff & 1 ? "left" : "right";
        const down = Boolean(nextButtons & diff);
        let clickCount = 1;
        if (down) {
          const now = performance.now();
          const last = lastClick;
          clickCount = last && last.button === button && now - last.at < DOUBLE_CLICK_MS && Math.hypot(x - last.x, y - last.y) < DOUBLE_CLICK_SLOP ? Math.min(3, last.count + 1) : 1;
          lastClick = { button, x, y, at: now, count: clickCount };
        } else {
          clickCount = lastClick?.button === button ? lastClick.count : 1;
        }
        send({ type: "mouse", action: down ? "down" : "up", x, y, button, buttons: nextButtons, clickCount, modifiers: 0 });
        return;
      }
      const heldButton: PreviewStreamMouseButton = nextButtons & 1 ? "left" : nextButtons & 2 ? "right" : "none";
      send({ type: "mouse", action: "move", x, y, button: heldButton, buttons: nextButtons, clickCount: 0, modifiers: 0 });
    },
    key: (_keysym, code) => {
      const info = KEY_CODES[code];
      if (!info) return;
      send({ type: "key", action: "down", key: info.key, code: info.code, keyCode: info.keyCode, ...(info.text ? { text: info.text } : {}), modifiers: 0 });
      send({ type: "key", action: "up", key: info.key, code: info.code, keyCode: info.keyCode, modifiers: 0 });
    },
    text: (typed) => {
      if (typed) send({ type: "text", text: typed });
    },
  };
}
