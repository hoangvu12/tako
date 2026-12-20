// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vite-plus/test";
import { holdTako, takoSourceId } from "./engine";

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
  const paint = { ink: "#ff8a00" };
  const hold = holdTako(`pace-${hz}`, { state: "working", paint, small: false, glideOutOfRest: false });
  const drawing = document.getElementById(takoSourceId(`pace-${hz}`, paint))!;
  hold.poke("spin", 20);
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
  it.each([144, 120, 90, 60])("draws a spinning tako 60 times a second on a %i Hz display", (hz) => {
    const draws = drawsPerSecond(hz);
    expect(draws).toBeGreaterThanOrEqual(59);
    expect(draws).toBeLessThanOrEqual(60.5);
  });
});
