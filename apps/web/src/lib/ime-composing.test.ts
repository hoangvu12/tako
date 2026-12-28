import { expect, it } from "vite-plus/test";
import { imeComposing } from "./ime-composing";

it("leaves an input method's keys to it, Enter or not", () => {
  expect(imeComposing({ isComposing: true, keyCode: 13 })).toBe(true);
  expect(imeComposing({ isComposing: false, keyCode: 229 })).toBe(true);
  expect(imeComposing({ isComposing: false, keyCode: 13 })).toBe(false);
});
