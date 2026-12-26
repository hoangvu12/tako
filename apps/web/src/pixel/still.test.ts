import { expect, it } from "vite-plus/test";

import { PIXEL_BODY_IDS } from "../../../../packages/shared/pixel-bodies";
import { stillSvgPaths } from "./core";

it("draws a body with eyes for every pixel body", () => {
  for (const body of PIXEL_BODY_IDS) {
    const still = stillSvgPaths(body);
    expect(still.body, body).not.toBe("");
    expect(still.eyes, body).not.toBe("");
  }
});
