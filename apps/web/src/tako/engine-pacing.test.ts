// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vite-plus/test";
import { holdTako, stillTakoMarkup, takoSourceId } from "./engine";
import { loadMove } from "./moves";
import type { Room } from "./room";

let frames: FrameRequestCallback[] = [];
let displayTime = 0;
vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
vi.stubGlobal("cancelAnimationFrame", () => {});
let report: IntersectionObserverCallback = () => {};
vi.stubGlobal("IntersectionObserver", class {
  constructor(callback: IntersectionObserverCallback) { report = callback; }
  observe() {}
  unobserve() {}
  disconnect() {}
});
const scrolled = (target: Element, isIntersecting: boolean) => report([{ target, isIntersecting } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);

function showFrames(hz: number, count: number, onShown: () => void = () => {}) {
  for (let shown = 0; shown < count; shown += 1) {
    displayTime += 1000 / hz;
    const due = frames;
    frames = [];
    for (const callback of due) callback(displayTime);
    onShown();
  }
}

function drawsPerSecond(hz: number): number {
  const hold = holdTako(`pace-${hz}`, { state: "blocked", paint: { ink: "#ff8a00" } });
  const drawing = document.getElementById(takoSourceId(`pace-${hz}`))!;
  showFrames(hz, hz * 2);
  let draws = 0, last = drawing.innerHTML;
  showFrames(hz, hz * 2, () => {
    if (drawing.innerHTML === last) return;
    draws += 1;
    last = drawing.innerHTML;
  });
  hold.release();
  return draws / 2;
}

describe("frame pacing", () => {
  it.each([144, 120, 90, 60])("draws a swaying tako 60 times a second on a %i Hz display", async (hz) => {
    await loadMove("sway");
    const draws = drawsPerSecond(hz);
    expect(draws).toBeGreaterThanOrEqual(59);
    expect(draws).toBeLessThanOrEqual(60.5);
  });
});

describe("idle beats", () => {
  it("lets no more than two of thirty idle takos move at once, and none under the pointer", async () => {
    await loadMove("jelly");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const names = Array.from({ length: 30 }, (_, i) => `idle-${i}`);
    const holds = names.map((who) => holdTako(who, { state: "idle", paint: { ink: "#ff8a00" } }));
    for (const hold of holds) hold.setIdleBeats(true);
    holds[0]!.setHovered(true);
    const drawings = names.map((who) => document.getElementById(takoSourceId(who))!);
    const step = () => { vi.advanceTimersByTime(1000 / 60); showFrames(60, 1); };
    for (let f = 0; f < 60; f += 1) step();
    let last = drawings.map((drawing) => drawing.innerHTML), most = 0, starts = 0, hoveredMoved = false;
    const was = new Set<number>();
    for (let f = 0; f < 60 * 40; f += 1) {
      step();
      const now = drawings.map((drawing) => drawing.innerHTML), moving = new Set(now.flatMap((markup, i) => (markup === last[i] ? [] : [i])));
      most = Math.max(most, moving.size);
      for (const i of moving) if (!was.has(i)) starts += 1;
      hoveredMoved ||= moving.has(0);
      was.clear();
      for (const i of moving) was.add(i);
      last = now;
    }
    for (const hold of holds) hold.release();
    vi.useRealTimers();
    expect(starts).toBeGreaterThan(10);
    expect(most).toBeLessThanOrEqual(2);
    expect(hoveredMoved).toBe(false);
  }, 30_000);
});

describe("blinks", () => {
  it("asks for no frames to blink eyes drawn shut, and draws a blink on eyes drawn open", () => {
    showFrames(60, 60);
    const shut = holdTako("blink-shut", { state: "idle", paint: { ink: "#ff8a00", look: "plain" } });
    const open = holdTako("blink-open", { state: "idle", paint: { ink: "#ff8a00", look: "wide-eyes" } });
    const drawing = (who: string) => document.getElementById(takoSourceId(who))!.innerHTML;
    showFrames(60, 60);
    expect(frames).toHaveLength(0);
    const standing = drawing("blink-open");
    shut.blink();
    showFrames(60, 4);
    expect(frames).toHaveLength(0);
    open.blink();
    showFrames(60, 4);
    expect(drawing("blink-open")).not.toBe(standing);
    showFrames(60, 60);
    expect(drawing("blink-open")).toBe(standing);
    shut.release();
    open.release();
  });
});

describe("standing drawings", () => {
  it("are kept for every tako through a sweep of hovers and blinks over thirty takos", () => {
    const paint = { ink: "#ff8a00", look: "wide-eyes" };
    const names = Array.from({ length: 30 }, (_, i) => `kept-${i}`);
    const holds = names.map((who) => holdTako(who, { state: "idle", paint }));
    showFrames(60, 30);
    for (const hold of holds) {
      hold.setHovered(true);
      showFrames(60, 30);
      hold.setHovered(false);
      showFrames(60, 30);
      hold.blink();
      showFrames(60, 30);
    }
    const formatting = vi.spyOn(Number.prototype, "toFixed"); // test-pattern-allowed: Number is the platform's; a kept drawing shows only as numbers not formatted again
    for (const who of names) for (const hovered of [false, true]) stillTakoMarkup("idle", paint, takoSourceId(who), hovered);
    const formatted = formatting.mock.calls.length;
    formatting.mockRestore();
    expect(formatted).toBe(0);
    for (const hold of holds) hold.release();
  });
});

describe("takos scrolled out of sight", () => {
  it("end their beat, so the takos still on screen keep theirs, and hold no timer until they come back standing", async () => {
    await loadMove("jelly");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const paint = { ink: "#ff8a00", look: "wide-eyes" };
    const names = Array.from({ length: 30 }, (_, i) => `scrolled-${i}`);
    const surfaces = names.map(() => document.createElement("span"));
    const holds = names.map((who, i) => holdTako(who, { state: "idle", paint, surface: surfaces[i] }));
    for (const hold of holds) hold.setIdleBeats(true);
    const drawings = names.map((who) => document.getElementById(takoSourceId(who))!);
    const scroll = (i: number, isIntersecting: boolean) => scrolled(surfaces[i]!, isIntersecting);
    const step = () => { vi.advanceTimersByTime(1000 / 60); showFrames(60, 1); };
    let last = drawings.map((drawing) => drawing.innerHTML);
    const gone: number[] = [];
    for (let f = 0; f < 60 * 60 && gone.length < 2; f += 1) {
      step();
      const now = drawings.map((drawing) => drawing.innerHTML), moving = now.flatMap((markup, i) => (markup === last[i] || gone.includes(i) ? [] : [i]));
      last = now;
      if (moving[0] === undefined) continue;
      gone.push(moving[0]);
      scroll(moving[0], false);
    }
    expect(gone).toHaveLength(2);
    let starts = 0;
    const was = new Set<number>();
    for (let f = 0; f < 60 * 40; f += 1) {
      step();
      const now = drawings.map((drawing) => drawing.innerHTML), moving = new Set(now.flatMap((markup, i) => (markup === last[i] ? [] : [i])));
      for (const i of moving) if (!was.has(i)) starts += 1;
      was.clear();
      for (const i of moving) was.add(i);
      last = now;
    }
    expect(starts).toBeGreaterThan(10);
    for (const i of gone) scroll(i, true);
    for (let f = 0; f < 5; f += 1) step();
    const standing = document.createElementNS("http://www.w3.org/2000/svg", "g");
    for (const i of gone) {
      standing.innerHTML = stillTakoMarkup("idle", paint, takoSourceId(names[i]!));
      expect(drawings[i]!.innerHTML).toBe(standing.innerHTML);
    }
    names.forEach((_, i) => scroll(i, false));
    expect(vi.getTimerCount()).toBe(0);
    for (const hold of holds) hold.release();
    vi.useRealTimers();
  }, 60_000);
});

describe("room", () => {
  it("fits a hop to the room around the marks on screen, not around one out of view", async () => {
    await loadMove("hop");
    const paint = { ink: "#ff8a00" }, onScreen = document.createElement("span"), outOfSight = document.createElement("span");
    const plenty = (): Room => [200, 200, 200, 200], none = (): Room => [0, 0, 0, 0];
    const holds = [holdTako("two-marks", { state: "idle", paint, surface: onScreen, room: plenty }), holdTako("two-marks", { state: "idle", paint, surface: outOfSight, room: none })];
    scrolled(outOfSight, false);
    showFrames(60, 10);
    for (const hold of holds) hold.setState("finished");
    const drawing = document.getElementById(takoSourceId("two-marks"))!, shifts: number[] = [];
    showFrames(60, 150, () => {
      const shift = /^<g transform="translate\(([^)]*)\) translate/.exec(drawing.innerHTML)?.[1];
      if (shift) shifts.push(...shift.split(" ").map((v) => Math.abs(Number(v))));
    });
    expect(shifts.length).toBeGreaterThan(0);
    expect(Math.max(...shifts)).toBeLessThan(0.01);
    for (const hold of holds) hold.release();
  });

  it("gives a bobbing tako its travel back when its list scrolls it away from the edge", async () => {
    await loadMove("head-bob");
    let room: Room = [0, 0, 0, 0];
    const hold = holdTako("scrolled-while-bobbing", { state: "working", paint: { ink: "#ff8a00" }, surface: document.createElement("span"), room: () => room });
    const drawing = document.getElementById(takoSourceId("scrolled-while-bobbing"))!;
    const largestShift = (frames: number) => {
      let largest = 0;
      showFrames(60, frames, () => {
        const shift = /^<g transform="translate\(([^)]*)\) translate/.exec(drawing.innerHTML)?.[1];
        if (shift) largest = Math.max(largest, ...shift.split(" ").map((v) => Math.abs(Number(v))));
      });
      return largest;
    };
    expect(largestShift(180)).toBeGreaterThan(1);
    room = [200, 200, 200, 200];
    showFrames(60, 120);
    expect(largestShift(180)).toBeLessThan(0.01);
    hold.release();
  });
});
