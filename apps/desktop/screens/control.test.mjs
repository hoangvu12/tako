import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

const electron = vi.hoisted(() => ({ child: null }));
vi.mock("electron", () => ({
  app: { isPackaged: false },
  MessageChannelMain: class { port1 = {}; port2 = {}; },
  utilityProcess: { fork: () => electron.child },
}));
const { startControl } = await import("./control.mjs");

beforeEach(() => {
  vi.useFakeTimers();
  electron.child = Object.assign(new EventEmitter(), { postMessage() {}, kill() {} });
});
afterEach(() => { vi.useRealTimers(); });

const start = () => {
  const seen = { released: false };
  const control = startControl({ page: { postMessage() {} }, area: {}, onNews() {}, onGone: () => control.stop() });
  void control.everythingReleased.then(() => { seen.released = true; });
  return { control, seen };
};

it("lets the next one start as soon as a control process that was told to stop is gone", async () => {
  const { control, seen } = start();
  control.stop();
  await vi.advanceTimersByTimeAsync(0);
  expect(seen.released).toBe(false);
  electron.child.emit("exit");
  await vi.advanceTimersByTimeAsync(0);
  expect(seen.released).toBe(true);
});

it("gives the helper time to let go when the control process is gone by itself", async () => {
  const { seen } = start();
  electron.child.emit("exit");
  await vi.advanceTimersByTimeAsync(2_000);
  expect(seen.released).toBe(false);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(seen.released).toBe(true);
});
