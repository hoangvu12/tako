export const HOLD_METHOD = "tako/hold";
export const HOLD_CONTEXT = "holdOpensMenu";

export function isHeld(event: { source: unknown; data: unknown }, frame: unknown): boolean {
  const data = event.data as { jsonrpc?: unknown; method?: unknown } | null;
  return frame !== null && frame !== undefined && event.source === frame && typeof data === "object" && data?.jsonrpc === "2.0" && data.method === HOLD_METHOD;
}

const HOLD_MS = 320;

export const APP_HOLD_SOURCE = `(function () {
  "use strict";
  var parent = window.parent;
  if (!parent || parent === window) return;
  var OWN = "a,button,input,select,textarea,label,summary,canvas,video,audio,[contenteditable],[role=button],[role=slider],[draggable=true]";
  var isOn = false, timer = 0, start = null, isHeld = false;
  var stop = function () { clearTimeout(timer); timer = 0; start = null; };
  window.addEventListener("message", function (event) {
    var context = event.source === parent && event.data && (event.data.result ? event.data.result.hostContext : event.data.params);
    if (context && typeof context.${HOLD_CONTEXT} === "boolean") isOn = context.${HOLD_CONTEXT};
  });
  window.addEventListener("touchstart", function (event) {
    stop();
    isHeld = false;
    if (!isOn || event.touches.length !== 1 || !event.target.closest || event.target.closest(OWN)) return;
    start = { x: event.touches[0].clientX, y: event.touches[0].clientY };
    timer = setTimeout(function () {
      stop();
      if (event.defaultPrevented) return;
      isHeld = true;
      parent.postMessage({ jsonrpc: "2.0", method: "${HOLD_METHOD}" }, "*");
    }, ${HOLD_MS});
  }, { passive: true });
  window.addEventListener("touchmove", function (event) {
    if (start && Math.hypot(event.touches[0].clientX - start.x, event.touches[0].clientY - start.y) > 8) stop();
  }, { passive: true });
  window.addEventListener("touchend", function (event) {
    stop();
    if (isHeld && event.cancelable) event.preventDefault();
  }, { passive: false });
  window.addEventListener("touchcancel", stop);
  ["contextmenu", "selectstart"].forEach(function (type) {
    window.addEventListener(type, function (event) { if (start || isHeld) event.preventDefault(); });
  });
})();`;
