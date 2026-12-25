import { expect, it } from "vite-plus/test";

import { localizedRelativeTime } from "./relative-time";

const now = Date.UTC(2026, 8, 10, 12, 0, 0);

it.each([
  [10_000, "now", "jetzt"],
  [3 * 60_000, "3 minutes ago", "vor 3 Minuten"],
  [2 * 3_600_000, "2 hours ago", "vor 2 Stunden"],
  [26 * 3_600_000, "yesterday", "gestern"],
  [3 * 86_400_000, "3 days ago", "vor 3 Tagen"],
])("%d ms ago reads %s in English and %s in German", (ago, english, german) => {
  expect(localizedRelativeTime(now - ago, "en", now)).toBe(english);
  expect(localizedRelativeTime(now - ago, "de", now)).toBe(german);
});

it("falls back to a date past a week and never goes negative", () => {
  expect(localizedRelativeTime(now - 10 * 86_400_000, "en", now)).toBe("Aug 31");
  expect(localizedRelativeTime(now + 60_000, "en", now)).toBe("now");
});
