import { afterEach, expect, it, vi } from "vite-plus/test";

import { localDay, localIso, localMinute } from "./local-time.ts";

afterEach(() => { vi.unstubAllEnvs(); });

it("writes a time as the person's clock reads it", () => {
  const at = Date.parse("2026-12-23T20:05:09Z");
  vi.stubEnv("TZ", "Asia/Ho_Chi_Minh");
  expect([localDay(at), localMinute(at), localIso(at)]).toEqual(["2026-12-24", "2026-12-24 03:05", "2026-12-24T03:05:09+07:00"]);
  vi.stubEnv("TZ", "America/St_Johns");
  expect(localIso(at)).toBe("2026-12-23T16:35:09-03:30");
  expect(Date.parse(localIso(at))).toBe(at);
});
