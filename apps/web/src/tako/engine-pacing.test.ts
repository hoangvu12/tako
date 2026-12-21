// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vite-plus/test";
import { holdTako, takoSourceId } from "./engine";
import { loadMove } from "./moves";

let frames: FrameRequestCallback[] = [];
let displayTime = 0;
vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
vi.stubGlobal("cancelAnimationFrame", () => {});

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
