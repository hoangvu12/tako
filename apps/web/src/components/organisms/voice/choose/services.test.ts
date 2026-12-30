import { beforeEach, expect, it } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { downloadedSoFar, downloadSize } from "./services";

beforeEach(() => setLocale("en"));

it("counts a download in millions of bytes, as the size on the page's approved texts does", () => {
  expect(downloadSize(184_767_961)).toBe("185 MB");
  expect(downloadedSoFar(73_907_184, 184_767_961)).toBe("74 of 185 MB");
});

it("counts a download of 1,000 MB or more in GB", () => {
  expect(downloadSize(1_002_000_000)).toBe("1 GB");
  expect(downloadSize(999_000_000)).toBe("999 MB");
});
