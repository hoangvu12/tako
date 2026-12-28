import { expect, it } from "vite-plus/test";

import { isVoiceSpeed, SPEEDS_TAKEN } from "./voice-speeds.ts";

it.each(Object.entries(SPEEDS_TAKEN))("every speed offered for %s can be saved", (_part, { min, max, step }) => {
  const offered = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, nth) => String(Number((min + nth * step).toFixed(2))));
  expect(offered.at(-1)).toBe(String(max));
  expect(offered.filter((speed) => !isVoiceSpeed(speed))).toEqual([]);
});

it("refuses a speed nothing takes", () => {
  for (const speed of ["0.45", "1.55", "2", "1.01", "fast", 1]) expect(isVoiceSpeed(speed)).toBe(false);
});
