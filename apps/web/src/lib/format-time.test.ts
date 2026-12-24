import { afterEach, expect, it, vi } from "vite-plus/test";

import { formatTime } from "./format-time";

afterEach(() => { vi.unstubAllEnvs(); });

it("follows the device to another time zone while the app stays open", () => {
  const at = Date.parse("2026-12-24T08:00:00Z");
  vi.stubEnv("TZ", "Europe/London");
  expect(formatTime(at)).toMatch(/^0?8:00/);
  vi.stubEnv("TZ", "Asia/Tokyo");
  expect(formatTime(at)).toMatch(/^(17|5):00/);
});
