import { describe, expect, it } from "vite-plus/test";
import { between, fit, pan, resized, zoomAt } from "./canvas-view";
import type { DesignBox, DesignView } from "./renderer";

const size = { width: 1000, height: 800 };
const onScreen = (view: DesignView, point: { x: number; y: number }) => ({ x: (point.x - view.x) * view.zoom, y: (point.y - view.y) * view.zoom });
const close = (got: { x: number; y: number }, wanted: { x: number; y: number }) => {
  expect(got.x).toBeCloseTo(wanted.x, 6);
  expect(got.y).toBeCloseTo(wanted.y, 6);
};

describe("the Canvas's view", () => {
  it("keeps the point under the pointer there while zooming, also at the smallest and largest zoom", () => {
    const view = { x: 120, y: -40, zoom: 0.5 };
    const point = { x: 620, y: 360 };
    for (const factor of [1.7, 0.4, 1000, 0.0001]) {
      const next = zoomAt(view, onScreen(view, point), factor);
      close(onScreen(next, point), onScreen(view, point));
      expect(next.zoom).toBeGreaterThanOrEqual(0.05);
      expect(next.zoom).toBeLessThanOrEqual(4);
    }
  });

  it("fits every box clear of the bar on top and the buttons below, never larger than asked", () => {
    const wide: DesignBox[] = [{ x: -300, y: 50, w: 390, h: 844 }, { x: 2600, y: 900, w: 1440, h: 900 }];
    const tall: DesignBox[] = [{ x: 40, y: -200, w: 390, h: 6000 }];
    for (const boxes of [wide, tall]) {
      const view = fit(boxes, size);
      for (const { x, y, w, h } of boxes) {
        const from = onScreen(view, { x, y }), to = onScreen(view, { x: x + w, y: y + h });
        expect(from.x).toBeGreaterThanOrEqual(33.9);
        expect(from.y).toBeGreaterThanOrEqual(99.9);
        expect(to.x).toBeLessThanOrEqual(966.1);
        expect(to.y).toBeLessThanOrEqual(730.1);
      }
    }
    expect(fit([{ x: 0, y: 0, w: 100, h: 100 }], size).zoom).toBe(1);
    expect(fit([{ x: 0, y: 0, w: 100, h: 100 }], size, 1.5).zoom).toBe(1.5);
  });

  it("glides between two views with no sideways swing: what both show in one place stays there", () => {
    const from = { x: 0, y: 0, zoom: 0.2 };
    const at = { x: 400, y: 250 };
    const to = zoomAt(from, at, 12);
    const point = { x: at.x / from.zoom, y: at.y / from.zoom };
    for (const done of [0, 0.1, 0.5, 0.9, 1]) close(onScreen(between(from, to, done), point), at);
  });

  it("keeps the middle in the middle when the Canvas changes size", () => {
    const view = pan({ x: 10, y: 20, zoom: 0.8 }, 33, -12);
    const middle = { x: view.x + 500 / view.zoom, y: view.y + 400 / view.zoom };
    close(onScreen(resized(view, size, { width: 700, height: 900 }), middle), { x: 350, y: 450 });
  });
});
