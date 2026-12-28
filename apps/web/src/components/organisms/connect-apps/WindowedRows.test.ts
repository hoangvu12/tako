import { describe, expect, it } from "vite-plus/test";

import { rowWindow } from "./WindowedRows";

describe("which rows of a long list are drawn", () => {
  it("draws the rows in view and a few either side, never past the ends", () => {
    expect(rowWindow(300, 52, 0, 520)).toEqual({ first: 0, last: 14 });
    expect(rowWindow(300, 52, -50 * 52, 520), "scrolled 50 rows down").toEqual({ first: 46, last: 64 });
    expect(rowWindow(300, 52, -1000 * 52, 520)).toEqual({ first: 300, last: 300 });
    expect(rowWindow(7, 52, 2000, 520), "a list below the fold draws nothing yet").toEqual({ first: 0, last: 0 });
  });
});
