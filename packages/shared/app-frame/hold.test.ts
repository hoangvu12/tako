// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { APP_HOLD_SOURCE, HOLD_CONTEXT, HOLD_METHOD, isHeld } from "./hold.ts";

const HELD = { jsonrpc: "2.0", method: HOLD_METHOD };

describe("a page held with a finger", () => {
  const posted: unknown[] = [];
  let page: EventTarget;

  beforeEach(() => {
    vi.useFakeTimers();
    posted.length = 0;
    document.body.innerHTML = `<p>Sales</p><button>Add</button>`;
    page = new EventTarget();
    const parent = { postMessage: (data: unknown) => posted.push(data) };
    const view = Object.assign(page, { parent });
    new Function("window", "setTimeout", "clearTimeout", APP_HOLD_SOURCE)(view, setTimeout, clearTimeout);
    say = (context) => page.dispatchEvent(Object.assign(new Event("message"), { source: parent, data: { jsonrpc: "2.0", id: 1, result: { hostContext: context } } }));
  });
  afterEach(() => vi.useRealTimers());

  let say: (context: object) => void;
  const touch = (type: string, on: string, y = 0) => {
    const event = new Event(type, { cancelable: true });
    Object.defineProperties(event, { target: { value: document.querySelector(on) }, touches: { value: type === "touchend" ? [] : [{ clientX: 0, clientY: y }] } });
    page.dispatchEvent(event);
    return event;
  };

  it("tells the chat once, and the finger's end presses nothing in the page", () => {
    say({ [HOLD_CONTEXT]: true });
    touch("touchstart", "p");
    vi.advanceTimersByTime(400);
    expect(posted).toEqual([HELD]);
    expect(touch("touchend", "p").defaultPrevented).toBe(true);
    touch("touchstart", "p");
    expect(touch("touchend", "p").defaultPrevented).toBe(false);
    vi.advanceTimersByTime(400);
    expect(posted).toEqual([HELD]);
  });

  it("stays quiet for a scroll, for the page's own controls, and where the chat has no use for it", () => {
    touch("touchstart", "p");
    vi.advanceTimersByTime(400);
    say({ [HOLD_CONTEXT]: true });
    touch("touchstart", "p");
    touch("touchmove", "p", 30);
    vi.advanceTimersByTime(400);
    touch("touchstart", "button");
    vi.advanceTimersByTime(400);
    expect(posted).toEqual([]);
  });

  it("is believed only from the page's own frame", () => {
    const frame = {};
    expect(isHeld({ source: frame, data: HELD }, frame)).toBe(true);
    expect(isHeld({ source: {}, data: HELD }, frame)).toBe(false);
    expect(isHeld({ source: null, data: HELD }, null)).toBe(false);
  });
});
