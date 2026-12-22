import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { MEDIA_PROPERTIES } from "../../../packages/shared/design/media-properties.ts";
import { layerOf } from "../../../packages/shared/design-drawing/files.ts";
import { LOGO, PHOTO } from "../../../packages/shared/design-drawing/testing/media-samples.ts";
import { writeSampleFiles } from "../../../packages/shared/design-drawing/testing/sample-files.ts";
import { designOf, type SampleNode } from "../../../packages/shared/design-drawing/testing/samples.ts";
import { pictureOf } from "./picture.ts";

type MediaProperty = keyof typeof MEDIA_PROPERTIES;

let folder: string;
beforeAll(() => { folder = mkdtempSync(join(tmpdir(), "designs-pictures-")); writeSampleFiles(folder); });
afterAll(() => rmSync(folder, { recursive: true, force: true }));

async function pictured(node: SampleNode): Promise<string> {
  const design = designOf({ width: 200, height: 200, background: "#ffffff", alignItems: "flex-start", children: [node] });
  return (await pictureOf(design, { screens: design.screens, maxSide: 200, folder })).bytes.toString("base64");
}

const IMAGE: SampleNode = { src: PHOTO, width: 100, height: 100, objectFit: "none" };
const FRAME: SampleNode = { width: 100, height: 100, backgroundImage: layerOf(PHOTO), backgroundSize: "50px 30px" };
const ICON: SampleNode = { icon: "lucide:minus", outline: "M 5 12 h 14", width: 100, height: 100 };
const PATH: SampleNode = { d: "M 10 10 h 60 v 60 h -60 z M 20 20 h 30 v 30 h -30 z M 30 90 l 30 -10", viewBox: "0 0 100 100", stroke: "#0000ff", strokeWidth: 8 };

const CHANGED: Record<MediaProperty, [SampleNode, SampleNode]> = {
  src: [IMAGE, { src: LOGO }],
  objectFit: [IMAGE, { objectFit: "contain" }],
  objectPosition: [IMAGE, { objectPosition: "0% 0%" }],
  backgroundImage: [FRAME, { backgroundImage: layerOf(LOGO), backgroundSize: "20px 30px" }],
  backgroundSize: [FRAME, { backgroundSize: "cover" }],
  backgroundPosition: [FRAME, { backgroundPosition: "10px 5px" }],
  backgroundRepeat: [FRAME, { backgroundRepeat: "no-repeat" }],
  icon: [ICON, { icon: "phosphor:minus", outline: "M 40 128 h 176 v 20 h -176 z" }],
  d: [PATH, { d: "M 10 10 h 20 v 20 z" }],
  viewBox: [PATH, { viewBox: "0 0 50 50" }],
  fill: [PATH, { fill: "none" }],
  fillRule: [{ ...PATH, d: "M 0 0 h 90 v 90 h -90 z M 20 20 h 30 v 30 h -30 z" }, { fillRule: "evenodd" }],
  stroke: [PATH, { stroke: "#ff0000" }],
  strokeWidth: [PATH, { strokeWidth: 2 }],
  strokeLinecap: [PATH, { strokeLinecap: "round" }],
  strokeLinejoin: [PATH, { strokeLinejoin: "bevel" }],
};

it.each(Object.keys(MEDIA_PROPERTIES) as MediaProperty[])("follows %s", async (property) => {
  const [node, change] = CHANGED[property];
  expect(await pictured({ ...node, ...change })).not.toBe(await pictured(node));
});
