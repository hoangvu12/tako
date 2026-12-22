import { pictureOf } from "../../../apps/server/designs/picture.ts";
import { TRIPS_PICTURE, tripsDesign } from "./design-samples.ts";
import type { PreviewRoute } from "../preview-fixture.ts";

export async function tripsPictureRoute(): Promise<PreviewRoute> {
  const design = tripsDesign("");
  const { bytes, mime } = await pictureOf(design, { screens: design.screens, maxSide: TRIPS_PICTURE.w });
  return { path: /^\/api\/bots\/[^/]+\/designs\/pictures\/trips\.png$/, method: "GET", handler: (_req, res) => { res.setHeader("content-type", mime); res.end(bytes); } };
}
