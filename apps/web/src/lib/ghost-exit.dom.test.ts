// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { playGhostExit } from "./ghost-exit";

let finish: () => void = () => {};
beforeEach(() => {
  const finished = new Promise<void>((resolve) => { finish = resolve; });
  HTMLElement.prototype.animate = vi.fn(() => ({ finished }) as unknown as Animation);
});
afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

it("plays the way out on an inert copy with no ids, then removes it", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const el = document.createElement("div");
  el.id = "palette";
  el.innerHTML = '<button id="row-1">Tako</button>';
  playGhostExit(el, host, (ghost) => [ghost.animate([{ opacity: 1 }, { opacity: 0 }], 100)]);
  const ghost = host.lastElementChild as HTMLElement;
  expect(ghost.getAttribute("aria-hidden")).toBe("true");
  expect(ghost.inert).toBe(true);
  expect(ghost.hasAttribute("data-exit-ghost")).toBe(true);
  expect(ghost.querySelector("[id]")).toBeNull();
  expect(ghost.id).toBe("");
  finish();
  await Promise.resolve();
  await Promise.resolve();
  expect(host.children).toHaveLength(0);
});

it("draws nothing into a host that has left the page", () => {
  const host = document.createElement("div");
  const play = vi.fn(() => []);
  playGhostExit(document.createElement("div"), host, play);
  expect(play).not.toHaveBeenCalled();
  expect(host.children).toHaveLength(0);
});
