// @vitest-environment happy-dom
import { act, createElement, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { BotAvatar, MausAvatar, type MausAvatarHandle, type MausAvatarProps } from "./Avatar";
import { UNREAD_NOTICE_MS, useUnreadNotice } from "./unread-notice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const observed: { callback: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null } = { callback: null };
class FakeIntersectionObserver {
  constructor(callback: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void) {
    observed.callback = callback;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);

let reducedMotion = false;
const motionListeners = new Set<() => void>();
vi.stubGlobal("matchMedia", (query: string) => ({
  get matches() { return query.includes("reduce") && reducedMotion; },
  addEventListener: (_: string, listener: () => void) => motionListeners.add(listener),
  removeEventListener: (_: string, listener: () => void) => motionListeners.delete(listener),
}));

let frameRequests = 0;
let host: HTMLDivElement;
let root: Root;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  const raf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
    frameRequests++;
    return raf(callback);
  };
});

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  frameRequests = 0;
  reducedMotion = false;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (avatars: Array<Partial<MausAvatarProps> & { ref?: React.Ref<MausAvatarHandle> }>) =>
  act(() => root.render(avatars.map((props, key) => createElement(MausAvatar, { key, color: "green", ...props }))));
const run = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const markOf = () => host.querySelector("[data-dusk-mark]")!;
/** The box the engine draws in: the mark's body, fitted inside the mark. */
const drawnOf = () => markOf().firstElementChild!;
/** Frames the shared loop asks for over `ms`, after the marks have had `settle` ms. */
const framesOver = (ms: number) => {
  frameRequests = 0;
  run(ms);
  return frameRequests;
};

describe("marks on the shared loop", () => {
  it("draws every busy mascot from one animation frame, about 60 times a second", () => {
    render(Array.from({ length: 12 }, (_, i) => ({ state: "working" as const, size: [24, 28, 36, 64][i % 4] })));
    run(100);
    const frames = framesOver(1000);
    expect(frames).toBeGreaterThanOrEqual(55);
    expect(frames).toBeLessThanOrEqual(70);
  });

  it("keeps a working mascot moving while the window is out of focus", () => {
    render([{ state: "working", size: 28 }]);
    run(100);
    act(() => { window.dispatchEvent(new Event("blur")); });
    expect(framesOver(1000)).toBeGreaterThanOrEqual(55);
    act(() => { window.dispatchEvent(new Event("focus")); });
  });

  it("paints a static mascot once, in its state's face, and then asks for nothing", () => {
    render([{ state: "sleeping", animated: false, size: 24 }]);
    run(100);
    expect(markOf().getAttribute("data-state")).toBe("sleeping");
    expect(host.querySelector("[data-dusk-mark] svg")).not.toBeNull();
    expect(host.querySelector("[data-dusk-mark] canvas")).toBeNull();
    expect(framesOver(2000)).toBe(0);
  });

  it("draws a sleeping mascot asleep even after it has moved, not in the resting face", () => {
    const drawing = () => document.getElementById(markOf().querySelector("use")!.getAttribute("href")!.slice(1))!.innerHTML;
    render([{ state: "working", animated: true }]);
    run(500);
    render([{ state: "idle", animated: false }]);
    run(3000);
    const resting = drawing();
    render([{ state: "sleeping", animated: false }]);
    run(3000);
    expect(drawing()).not.toBe(resting);
  });

  it("keeps a bot moving while one of its marks works, though another of them shows it asleep", () => {
    render([{ botId: "nova", state: "sleeping", animated: true }]);
    run(2000);
    render([{ botId: "nova", state: "sleeping", animated: true }, { botId: "nova", state: "working", animated: true }]);
    run(500);
    expect(framesOver(1000)).toBeGreaterThan(30);
  });

  it("turns its head back to the front when idle beats stop in the middle of a glance", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.9);
    render([{ state: "idle", idleBeats: true }]);
    run(2000);
    const drawing = () => document.getElementById(markOf().querySelector("use")!.getAttribute("href")!.slice(1))!.innerHTML;
    const facingFront = drawing();
    for (let waited = 0; waited < 12_000 && drawing() === facingFront; waited += 100) run(100);
    expect(drawing()).not.toBe(facingFront);
    render([{ state: "idle", idleBeats: false }]);
    run(2000);
    expect(drawing()).toBe(facingFront);
    vi.mocked(Math.random).mockRestore();
  });

  it("forgets the pointer once it stops following it, and rests facing front with its eyes shut", () => {
    const drawing = () => document.getElementById(markOf().querySelector("use")!.getAttribute("href")!.slice(1))!.innerHTML;
    render([{ state: "idle", animated: true }]);
    run(3000);
    const resting = drawing();
    act(() => { host.firstElementChild!.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 40, clientY: 4 })); });
    run(1000);
    expect(drawing()).not.toBe(resting);
    render([{ state: "idle", animated: false }]);
    run(3000);
    expect(drawing()).toBe(resting);
  });

  it("stops following the pointer when a drag cancels it", () => {
    const drawing = () => document.getElementById(markOf().querySelector("use")!.getAttribute("href")!.slice(1))!.innerHTML;
    render([{ state: "idle", animated: true }]);
    run(3000);
    const resting = drawing();
    act(() => { host.firstElementChild!.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 40, clientY: 4 })); });
    run(1000);
    expect(drawing()).not.toBe(resting);
    act(() => { host.firstElementChild!.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true })); });
    run(3000);
    expect(drawing()).toBe(resting);
  });

  it("lets an idle mascot settle to no frames, and wakes it for a blink of eyes drawn open", () => {
    const ref = createRef<MausAvatarHandle>();
    render([{ state: "idle", size: 24, look: "wide-eyes", ref }]);
    run(1000);
    expect(framesOver(2000)).toBe(0);
    act(() => ref.current!.blink());
    expect(framesOver(500)).toBeGreaterThan(5);
    expect(framesOver(2000)).toBe(0);
  });

  it("lets a resting mascot that keeps idle beats blink or glance about within twelve seconds, then rest again", () => {
    render([{ state: "idle", size: 56, idleBeats: true, look: "wide-eyes" }]);
    run(500);
    expect(framesOver(5400)).toBe(0);
    expect(framesOver(7000)).toBeGreaterThan(5);
  });

  it("lets a sleeping mascot with idle beats stay still: no blink or glance", () => {
    render([{ state: "sleeping", size: 56, idleBeats: true }]);
    run(500);
    expect(framesOver(30_000)).toBe(0);
  });

  it("draws a preview, or a room label's readable tako, apart from the bot's own tako", () => {
    const bot = { id: "rivet", name: "Rivet", color: "green" as const };
    const sources = (marks: Array<{ apartFromBot?: boolean; readable?: boolean }>) => {
      act(() => root.render(marks.map((props, key) => createElement(BotAvatar, { key, bot, state: "working", ...props }))));
      return [...host.querySelectorAll("use")].map((use) => use.getAttribute("href"));
    };
    const [row, sameBot] = sources([{}, {}]);
    expect(sameBot).toBe(row);
    for (const apart of [{ apartFromBot: true }, { readable: true }]) {
      const [rowAgain, drawnApart] = sources([{}, apart]);
      expect(drawnApart, JSON.stringify(apart)).not.toBe(rowAgain);
    }
  });

  it("keeps a spin going when the tako changes look in the middle of it", () => {
    const ref = createRef<MausAvatarHandle>();
    const drawing = () => document.getElementById(markOf().querySelector("use")!.getAttribute("href")!.slice(1))!.innerHTML;
    const spunInto = (first: string) => {
      render([{ botId: "quill", look: first, ref }]);
      run(3200);
      act(() => ref.current!.spin());
      run(160);
      render([{ botId: "quill", look: "headphones", ref }]);
      run(160);
      const drawn = drawing();
      render([]);
      run(480);
      return drawn;
    };
    expect(spunInto("plain")).toBe(spunInto("headphones"));
  });

  it("settles soon after a turn ends, then sleeps", () => {
    render([{ state: "working", size: 28 }]);
    run(1000);
    render([{ state: "idle", size: 28 }]);
    run(2000);
    expect(framesOver(3000)).toBe(0);
  });

  it("lets an unread mascot play its notice, then draws nothing while the news waits", () => {
    function Row({ unread }: { unread: boolean }) {
      return createElement(MausAvatar, { color: "green", state: unread ? "notifying" : "idle", size: 42, animated: useUnreadNotice(unread) });
    }
    act(() => root.render(createElement(Row, { unread: false })));
    run(200);
    act(() => root.render(createElement(Row, { unread: true })));
    expect(framesOver(2000)).toBeGreaterThan(20);
    run(UNREAD_NOTICE_MS);
    run(2000);
    expect(framesOver(30_000)).toBe(0);
  });

  it("stops drawing a mascot that leaves the screen", () => {
    render([{ state: "working", size: 36 }]);
    run(200);
    act(() => observed.callback!([{ target: drawnOf(), isIntersecting: false }]));
    expect(framesOver(1000)).toBe(0);
    act(() => observed.callback!([{ target: drawnOf(), isIntersecting: true }]));
    expect(framesOver(500)).toBeGreaterThan(5);
  });

  it("holds still under reduced motion: no move, blink or spin", () => {
    reducedMotion = true;
    act(() => { for (const listener of motionListeners) listener(); });
    const ref = createRef<MausAvatarHandle>();
    render([{ state: "celebrate", size: 64, ref }]);
    run(200);
    act(() => { ref.current!.blink(); ref.current!.spin(); });
    expect(framesOver(2000)).toBe(0);
  });

  it("calms an animating mascot when reduced motion is switched on", () => {
    render([{ state: "working", size: 36 }]);
    run(200);
    reducedMotion = true;
    act(() => { for (const listener of motionListeners) listener(); });
    run(100);
    expect(framesOver(1000)).toBe(0);
  });

  it("calms an animating mascot when the app's own reduced-motion setting is switched on", async () => {
    render([{ state: "working", size: 36 }]);
    run(200);
    await act(async () => { document.documentElement.dataset.reducedMotion = "true"; });
    run(100);
    expect(framesOver(1000)).toBe(0);
    delete document.documentElement.dataset.reducedMotion;
  });

  it("stops a resting mascot's idle beats once they are turned off", () => {
    render([{ state: "idle", size: 56, idleBeats: true }]);
    run(500);
    render([{ state: "idle", size: 56, idleBeats: false }]);
    expect(framesOver(13_000)).toBe(0);
  });
});
