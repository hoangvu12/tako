import { describe, expect, it } from "vite-plus/test";
import { TAKO_LOOK_IDS, takoLookId, type TakoLookId } from "../../../../../packages/shared/tako-looks";
import type { FaceLook } from "../faces";
import type { TakoKey } from "./key";
import { REST } from "./rest";
import { drawTako } from "./tako";

const INK = "#8a7a9e";
const CALM: FaceLook = { face: "content", eyesOpen: 1, eyeGrow: [1, 1] };
const WORKING: FaceLook = { face: "working", eyesOpen: 1, eyeGrow: [1, 1] };
const drawn = (look: TakoLookId, key: TakoKey = REST, face: FaceLook = CALM, ink = INK) => drawTako(key, { ink, faceInk: "#2a1116", body: "regular", look }, face, "t");
const BODY_FILL = `style="fill:${INK};stroke:${INK}"`;
const LAPTOP_GREY = "#dcdae4";

describe("the looks", () => {
  it("draws every look, each differently from plain and from the others", () => {
    const pictures = TAKO_LOOK_IDS.map((look) => drawn(look));
    expect(new Set(pictures).size).toBe(TAKO_LOOK_IDS.length);
  });

  it("draws a bot saved with a dropped hat as plain", () => {
    expect(drawn(takoLookId("top-hat"))).toBe(drawn("plain"));
  });

  it("shows the working face in place of a look's own eyes while working", () => {
    expect(drawn("smug", REST, WORKING)).toBe(drawn("plain", REST, WORKING));
    expect(drawn("smug")).not.toBe(drawn("plain"));
  });

  it("keeps a worn look on the face whatever face it shows", () => {
    expect(drawn("glasses", REST, WORKING)).not.toBe(drawn("plain", REST, WORKING));
  });

  it("draws a held thing in front of the body facing us and behind it turned away", () => {
    const front = drawn("laptop"), away = drawn("laptop", { ...REST, faceOn: 0 });
    expect(front.indexOf(LAPTOP_GREY)).toBeGreaterThan(front.indexOf(BODY_FILL));
    expect(away.indexOf(LAPTOP_GREY)).toBeGreaterThan(-1);
    expect(away.indexOf(LAPTOP_GREY)).toBeLessThan(away.indexOf(BODY_FILL));
  });

  it("keeps the tako's own hands in while it holds something", () => {
    const waving: TakoKey = { ...REST, hands: [{ root: [100, 80], tip: [120, 60], r: 5 }] };
    expect(drawn("mug", waving)).toBe(drawn("mug"));
    expect(drawn("plain", waving)).not.toBe(drawn("plain"));
  });

  it("paints every look from a body colour given as a CSS variable", () => {
    for (const look of TAKO_LOOK_IDS) expect(drawn(look, REST, CALM, "var(--tako-plum, #604878)"), look).not.toMatch(/NaN|undefined/);
  });
});
