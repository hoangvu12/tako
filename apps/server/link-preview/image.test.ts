import { expect, it } from "vite-plus/test";

import { encodePng } from "../../../scripts/testing/png.ts";
import { sniffImage } from "./image.ts";

it("refuses a picture whose header claims a huge canvas", () => {
  const picture = encodePng(2, 1, () => [200, 200, 200]);
  expect(sniffImage(picture)).toEqual({ type: "image/png", width: 2, height: 1 });
  picture.writeUInt32BE(50_000, 16);
  expect(sniffImage(picture)).toBeNull();
});
