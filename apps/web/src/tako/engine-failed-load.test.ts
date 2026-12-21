// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vite-plus/test";
import { holdTako, stillTakoMarkup, takoSourceId } from "./engine";
import { loadMove } from "./moves";

vi.mock("./moves/sway.json", () => {
  throw new Error("This build's move files are gone");
});

let frames: FrameRequestCallback[] = [];
let displayTime = 0;
vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
vi.stubGlobal("cancelAnimationFrame", () => {});

function showFrames(count: number) {
  for (let shown = 0; shown < count; shown += 1) {
    displayTime += 1000 / 60;
    const due = frames;
    frames = [];
    for (const callback of due) callback(displayTime);
  }
}

const paint = { ink: "#ff8a00" };
const swayFailed = () => expect(loadMove("sway")).rejects.toThrow();

describe("a move that fails to load", () => {
  it("leaves a tako standing with no frames asked for", async () => {
    const hold = holdTako("fails-standing", { state: "blocked", paint });
    await swayFailed();
    showFrames(60);
    expect(frames).toHaveLength(0);
    expect(document.getElementById(takoSourceId("fails-standing"))!.innerHTML).toBe(stillTakoMarkup("blocked", paint, takoSourceId("fails-standing")));
    hold.release();
  });

  it("ends the move of the state before, and stands", async () => {
    await loadMove("head-bob");
    const hold = holdTako("fails-after-work", { state: "working", paint });
    showFrames(60);
    hold.setState("blocked");
    await swayFailed();
    showFrames(120);
    expect(frames).toHaveLength(0);
    expect(document.getElementById(takoSourceId("fails-after-work"))!.innerHTML).toBe(stillTakoMarkup("blocked", paint, takoSourceId("fails-after-work")));
    hold.release();
  });
});
