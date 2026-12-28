import { designOf } from "../../../../../../../packages/shared/design-drawing/testing/samples";

export const LATE_FONT = "late-mono_1.0.0_wght-normal_latin.woff2";
export const LATE_PHOTO = "img_00000000000000c3_120x80.png";
export const PLACE_OF_LATE_PHOTO = { x: 320, y: 20 };

const inLateFont = { fontFamily: "Late Mono", fonts: "late-mono_1.0.0_wght-normal:latin" };

const drawn = designOf(
  { width: 200, background: "#f7f5f0", children: [{ text: "Twenty pages, a walk by the river and coffee after it" }] },
  { left: 300, width: 200, height: 100, background: "#ffffff", children: [{ src: LATE_PHOTO }] },
);

export const lateDesign = { ...drawn, nodes: { ...drawn.nodes, n2: { ...drawn.nodes.n2!, ...inLateFont } } };
