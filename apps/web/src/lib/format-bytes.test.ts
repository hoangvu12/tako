import { afterEach, expect, it } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { formatBytes } from "./format-bytes";

const KB = 1024, MB = KB * 1024, GB = MB * 1024, TB = GB * 1024;
afterEach(() => { setLocale("en"); });

it.each([
  [0, "0 KB"], [300, "1 KB"], [2 * KB, "2 KB"], [2 * KB + 1, "3 KB"], [1023 * KB + 1, "1 MB"],
  [1.4 * MB, "1.4 MB"], [3 * MB, "3 MB"], [9.96 * MB, "10 MB"], [12.4 * MB, "12 MB"], [1023.6 * MB, "1 GB"],
  [12.4 * GB, "12.4 GB"], [1023.97 * GB, "1 TB"], [2.5 * TB, "2.5 TB"],
])("writes %d bytes as %s", (bytes, words) => {
  setLocale("en");
  expect(formatBytes(bytes)).toBe(words);
});

it("writes the number the way the app's language does", () => {
  setLocale("de");
  expect(formatBytes(1.4 * MB)).toBe("1,4 MB");
});
