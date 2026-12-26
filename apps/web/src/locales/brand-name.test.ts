import { describe, expect, it } from "vite-plus/test";
import { locales } from "./index";

describe("the app is Tako, not its old name", () => {
  it("no locale still says the old name", () => {
    const offending = Object.entries(locales).flatMap(([code, pack]) => Object.entries(pack)
      .filter(([, value]) => /takodachi/i.test(value ?? ""))
      .map(([key]) => `${code}:${key}`));
    expect(offending).toEqual([]);
  });
});
