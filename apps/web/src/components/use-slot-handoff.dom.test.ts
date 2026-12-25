// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";
import { useSlotHandoff } from "./use-slot-handoff";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Bar({ label, send }: { label: string; send: boolean }) {
  const ref = useSlotHandoff(true);
  return createElement("div", { ref }, createElement("button", { key: "mic" }, label), send ? createElement("button", { key: "send" }, "send") : null);
}

it("reads the round button's colours only when the bar's buttons change, never on every render", async () => {
  vi.useFakeTimers();
  const styles = vi.spyOn(window, "getComputedStyle");
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  try {
    await act(async () => root.render(createElement(Bar, { label: "mic", send: false })));
    expect(styles, "a fresh bar reads nothing while it mounts").not.toHaveBeenCalled();
    await act(async () => { vi.runAllTimers(); });
    const read = styles.mock.calls.length;
    for (const label of ["m", "mi", "mic"]) await act(async () => root.render(createElement(Bar, { label, send: false })));
    expect(styles.mock.calls.length, "re-renders with the same buttons force no style").toBe(read);
    await act(async () => root.render(createElement(Bar, { label: "mic", send: true })));
    expect(styles.mock.calls.length, "a new round button is read to hand over").toBeGreaterThan(read);
  } finally {
    act(() => root.unmount());
    styles.mockRestore();
    vi.useRealTimers();
  }
});

function SendOrStop({ isRunning }: { isRunning: boolean }) {
  const ref = useSlotHandoff(true);
  return createElement("div", { ref }, isRunning
    ? createElement("button", { key: "stop", style: { backgroundColor: "rgb(200, 0, 0)", color: "rgb(255, 255, 255)" } }, "Stop")
    : createElement("button", { key: "send", style: { backgroundColor: "rgb(0, 0, 200)", color: "rgb(255, 255, 255)" } }, "Send"));
}

it("fades the first Send into Stop, though the bar drew again before the page had painted", async () => {
  vi.useFakeTimers();
  const fades: Keyframe[][] = [];
  const animate = HTMLElement.prototype.animate;
  HTMLElement.prototype.animate = (frames) => { fades.push(frames as Keyframe[]); return {} as Animation; };
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const draw = (isRunning: boolean) => act(async () => root.render(createElement(SendOrStop, { isRunning })));
  try {
    await draw(false);
    await draw(false);
    await act(async () => { vi.runAllTimers(); });
    await draw(true);
    expect(fades.map((frames) => frames.map((frame) => frame.backgroundColor))).toEqual([["rgb(0, 0, 200)", "rgb(200, 0, 0)"]]);
  } finally {
    act(() => root.unmount());
    HTMLElement.prototype.animate = animate;
    vi.useRealTimers();
  }
});
