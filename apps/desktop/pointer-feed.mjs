export const FEED_POINTER_MS = 50;

export function feedPointer({ win, cursor, isListening, everyMs = FEED_POINTER_MS }) {
  let wasOver = false;
  const timer = setInterval(() => {
    if (win.isDestroyed()) return clearInterval(timer);
    const point = isListening() ? cursor() : null;
    if (!point) { wasOver = false; return; }
    const at = win.getBounds(), x = point.x - at.x, y = point.y - at.y;
    const isOver = x >= 0 && y >= 0 && x < at.width && y < at.height;
    if (isOver) win.webContents.sendInputEvent({ type: "mouseMove", x, y });
    else if (wasOver) win.webContents.sendInputEvent({ type: "mouseLeave", x: Math.max(-1, Math.min(at.width, x)), y: Math.max(-1, Math.min(at.height, y)) });
    wasOver = isOver;
  }, everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
