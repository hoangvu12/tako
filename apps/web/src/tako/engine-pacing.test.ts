// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vite-plus/test";
import { holdTako, takoSourceId } from "./engine";

let frames: FrameRequestCallback[] = [];
let displayTime = 0;
vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
vi.stubGlobal("cancelAnimationFrame", () => {});

function drawsPerSecond(hz: number): number {
  const paint = { ink: "#ff8a00" };
  const hold = holdTako(`pace-${hz}`, { state: "working", paint, small: false, glideOutOfRest: false });
  const drawing = document.getElementById(takoSourceId(`pace-${hz}`, paint))!;
  let draws = 0, last = drawing.innerHTML;
  for (let shown = 0; shown < hz * 2; shown += 1) {
    displayTime += 1000 / hz;
    const due = frames;
    frames = [];
    for (const callback of due) callback(displayTime);
    if (drawing.innerHTML !== last) {
      draws += 1;
      last = drawing.innerHTML;
    }
  }
  hold.release();
  return draws / 2;
}

describe("frame pacing", () => {
  it.each([144, 120, 90, 60])("draws a busy tako 60 times a second on a %i Hz display", (hz) => {
    const draws = drawsPerSecond(hz);
    expect(draws).toBeGreaterThanOrEqual(59);
    expect(draws).toBeLessThanOrEqual(60.5);
  });
});
