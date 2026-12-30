import { expect, it } from "vite-plus/test";
import { cssHex } from "./colors";

it("reads the page's computed colours as hex, and nothing for a clear one", () => {
  expect(cssHex("rgb(18, 111, 212)")).toBe("#126fd4");
  expect(cssHex("rgba(0, 0, 0, 0)")).toBeNull();
  expect(cssHex("rgb(28 28 28 / 0.9)")).toBe("#1c1c1c");
  expect(cssHex("#FDFDFD")).toBe("#fdfdfd");
  expect(cssHex("")).toBeNull();
});
