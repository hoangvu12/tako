import { expect, it } from "vite-plus/test";
import { cameraFitting, GROUP_WITHIN, grouped, onScreen, type LatLon } from "./geo";

const SIZE = { width: 708, height: 440 };
const CLEAR = { top: 83, right: 45, bottom: 170, left: 45 };
const CASTLE = { lat: 38.7139, lon: -9.1335 };
const PANTHEON = { lat: 38.715, lon: -9.1247 };
const RAMIRO = { lat: 38.7202, lon: -9.1357 };

it("shows every place inside the part of the map that controls and tiles leave clear", () => {
  for (const positions of [[CASTLE, PANTHEON, RAMIRO], [CASTLE, { lat: 48.8583, lon: 2.2945 }], [{ lat: -33.8568, lon: 151.2153 }, { lat: -37.8136, lon: 144.9631 }]]) {
    const camera = cameraFitting(positions, SIZE, CLEAR);
    for (const position of positions) {
      const { x, y } = onScreen(position, camera, SIZE);
      expect(x).toBeGreaterThanOrEqual(CLEAR.left - 0.5);
      expect(x).toBeLessThanOrEqual(SIZE.width - CLEAR.right + 0.5);
      expect(y).toBeGreaterThanOrEqual(CLEAR.top - 0.5);
      expect(y).toBeLessThanOrEqual(SIZE.height - CLEAR.bottom + 0.5);
    }
  }
});

it("puts one place in the middle of the clear part, at street level", () => {
  const camera = cameraFitting([CASTLE], SIZE, CLEAR);
  expect(camera.zoom).toBe(15);
  const { x, y } = onScreen(CASTLE, camera, SIZE);
  expect([Math.round(x), Math.round(y)]).toEqual([354, 177]);
});

it("does not zoom past street level for places a few steps apart", () => {
  expect(cameraFitting([CASTLE, { lat: 38.71391, lon: -9.13351 }], SIZE, CLEAR).zoom).toBe(16);
});

it("gathers places closer than a pin's width into one spot and leaves the rest alone", () => {
  const camera = cameraFitting([CASTLE, PANTHEON, RAMIRO], SIZE, CLEAR);
  const besideCastle: LatLon = { lat: 38.71392, lon: -9.13352 };
  const groups = grouped([CASTLE, PANTHEON, besideCastle, RAMIRO], (position) => onScreen(position, camera, SIZE), GROUP_WITHIN.pins);
  expect(groups.map(({ pins }) => pins)).toEqual([[CASTLE, besideCastle], [PANTHEON], [RAMIRO]]);
});
