import { describe, expect, it } from "vite-plus/test";
import { clampView, fitScale, wheelGesture, zoomAbout, zoomStep } from "./image-zoom";

const picture = { w: 4000, h: 3000 };
const stage = { w: 1000, h: 800 };

describe("image zoom", () => {
  it("fits a large picture inside the box and never enlarges a small one", () => {
    expect(fitScale(picture, stage)).toBe(0.25);
    expect(fitScale({ w: 200, h: 100 }, stage)).toBe(1);
  });

  it("walks the zoom steps both ways and stops at 1600% and at 10% or the fit when that is smaller", () => {
    expect(zoomStep(1, 1)).toBe(1.25);
    expect(zoomStep(1, -1)).toBe(0.75);
    expect(zoomStep(0.29, 1)).toBe(0.33);
    expect(zoomStep(0.29, -1)).toBe(0.25);
    expect(zoomStep(0.1, -1)).toBe(0.1);
    expect(zoomStep(16, 1)).toBe(16);
    expect(zoomAbout({ scale: 1, centreOffset: { x: 0, y: 0 } }, 100, { x: 0, y: 0 }, picture, stage, 0.25).scale).toBe(16);
    expect(zoomAbout({ scale: 1, centreOffset: { x: 0, y: 0 } }, 0.001, { x: 0, y: 0 }, picture, stage, 0.25).scale).toBe(0.1);
    expect(zoomAbout({ scale: 0.05, centreOffset: { x: 0, y: 0 } }, 0.001, { x: 0, y: 0 }, picture, stage, 0.04).scale).toBe(0.04);
    expect(zoomStep(0.04, -1)).toBe(0.04);
  });

  it("keeps the point under the pointer still while zooming", () => {
    const from = { scale: 1, centreOffset: { x: 0, y: 0 } };
    const at = { x: 200, y: -100 };
    const to = zoomAbout(from, 2, at, picture, stage, 0.25);
    const pictureX = (at.x - from.centreOffset.x) / from.scale;
    const pictureY = (at.y - from.centreOffset.y) / from.scale;
    expect(to.centreOffset.x + pictureX * to.scale).toBeCloseTo(at.x);
    expect(to.centreOffset.y + pictureY * to.scale).toBeCloseTo(at.y);
  });

  it("never lets a picture larger than the stage show past its edges, and centres a smaller one", () => {
    expect(clampView({ scale: 1, centreOffset: { x: 99999, y: -99999 } }, picture, stage).centreOffset).toEqual({ x: 1500, y: -1100 });
    expect(clampView({ scale: 0.2, centreOffset: { x: 300, y: 300 } }, picture, stage).centreOffset).toEqual({ x: 0, y: 0 });
    expect(clampView({ scale: 0.3, centreOffset: { x: 300, y: 300 } }, picture, stage).centreOffset).toEqual({ x: 100, y: 50 });
  });

  it("zooms on a pinch or a Ctrl or ⌘ wheel and pans on a plain wheel", () => {
    const wheel = { deltaX: 0, deltaY: -50, deltaMode: 0, ctrlKey: false, metaKey: false };
    expect(wheelGesture({ ...wheel, ctrlKey: true })).toEqual({ zoom: Math.exp(0.5) });
    expect(wheelGesture({ ...wheel, metaKey: true })).toEqual({ zoom: Math.exp(0.5) });
    expect(wheelGesture({ ...wheel, deltaX: 10 })).toEqual({ pan: { x: -10, y: 50 } });
    expect(wheelGesture({ ...wheel, deltaMode: 1 })).toEqual({ pan: { x: -0, y: 800 } });
  });
});
