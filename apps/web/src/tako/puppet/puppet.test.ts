import { describe, expect, it } from "vite-plus/test";
import { TAKO_BODY_IDS } from "../../../../../packages/shared/tako-looks";
import { hemShown } from "./hem";
import type { TakoKey } from "./key";
import { blendKeys, moveTimeline, timeline } from "./move";
import { drawKey, type PuppetPaint } from "./paint";
import { REST } from "./rest";
import { BODY_SCALES, onBody } from "./style";

const PAINT: PuppetPaint = { ink: "#8a7a9e", faceInk: "#2a1116", face: "content", ring: false, faceLines: 1, eyesOpen: 1, eyeGrow: [1, 1] };
const lowest = (key: TakoKey) => Math.max(...key.outline.map((p) => p[1]));
const widthOf = (key: TakoKey) => Math.max(...key.outline.map((p) => p[0])) - Math.min(...key.outline.map((p) => p[0]));
const moved = (key: TakoKey, dx: number, dy: number): TakoKey => {
  const at = ([x, y]: [number, number]): [number, number] => [x + dx, y + dy];
  return { ...key, outline: key.outline.map(at), head: at(key.head), inner: key.inner.map(at), face: { ...key.face, eyes: key.face.eyes.map(([a, b]): [[number, number], [number, number]] => [at(a), at(b)]), mouth: at(key.face.mouth), blush: key.face.blush.map(at) } };
};
const upsideDown = (key: TakoKey): TakoKey => {
  const flip = ([x, y]: [number, number]): [number, number] => [128 - x, 128 - y];
  return { ...key, outline: key.outline.map(flip), up: [0, 1], inner: key.inner.map(flip), head: flip(key.head) };
};

describe("the tako's bodies", () => {
  it("stands every body on the regular body's floor, as wide as its scale", () => {
    for (const body of TAKO_BODY_IDS) {
      const key = onBody(REST, body);
      expect(lowest(key), body).toBeCloseTo(lowest(REST), 6);
      expect(widthOf(key) / widthOf(REST), body).toBeCloseTo(BODY_SCALES[body][0], 6);
    }
  });
});

describe("moving between drawings", () => {
  const away = moved(REST, 12, -20);

  it("blends from the first key to the second", () => {
    expect(blendKeys(REST, away, 0).outline).toEqual(REST.outline);
    expect(blendKeys(REST, away, 1).outline[5]![0]).toBeCloseTo(away.outline[5]![0], 9);
    expect(blendKeys(REST, away, 0.5).head[1]).toBeCloseTo(REST.head[1] - 10, 9);
  });

  it("grows a hand out of the body when only the second key holds one", () => {
    const waving: TakoKey = { ...REST, hands: [{ root: [100, 80], tip: [120, 60], r: 5 }] };
    expect(blendKeys(REST, waving, 0).hands[0]!.r).toBe(0);
    expect(blendKeys(REST, waving, 0.5).hands[0]!.r).toBeCloseTo(2.5, 9);
    expect(blendKeys(waving, REST, 1).hands[0]!.r).toBe(0);
  });

  it("starts and ends a timeline on its keys and passes through each stop", () => {
    const play = timeline([{ t: 0, key: REST, hold: true }, { t: 0.5, key: away }, { t: 1, key: REST, hold: true }]);
    expect(play(-1)).toBe(REST);
    expect(play(2)).toBe(REST);
    expect(play(0.5).head).toEqual(away.head);
    expect(play(0.25).head[1]).toBeLessThan(REST.head[1]);
  });

  it("rocks the hem with each new key of a move and holds it still on the standing drawing", () => {
    const play = moveTimeline({ rest: REST, up: away }, [{ t: 0, key: "rest", hold: true }, { t: 0.5, key: "up", hold: true }, { t: 1, key: "rest", hold: true }]);
    expect(play(0).hemPhase).toBe(0);
    expect(play(0.5).hemPhase).not.toBe(0);
    expect(play(1).hemPhase).toBe(0);
  });

  it("hides the hem wave on an upside-down drawing and shows it on the standing one", () => {
    expect(hemShown(REST)).toBe(1);
    expect(hemShown(upsideDown(REST))).toBe(0);
  });
});

describe("drawing a key", () => {
  const drawn = (paint: Partial<PuppetPaint> = {}, key: TakoKey = REST) => drawKey(key, { ...PAINT, ...paint }, "t");

  it("draws each face, the ring and each face-worn look differently", () => {
    const faces = ["content", "happy", "excited", "working", "sideEye", "peek", "crying", "asleep"] as const;
    expect(new Set(faces.map((face) => drawn({ face }))).size).toBe(faces.length);
    expect(drawn({ ring: true })).not.toBe(drawn());
    expect(new Set([drawn(), drawn({ wear: "shades" }), drawn({ wear: "moustache" })]).size).toBe(3);
  });

  it("closes open eyes for a blink, and leaves the calm face's shut eyes as they are", () => {
    expect(drawn({ face: "working", eyesOpen: 0.2 })).not.toBe(drawn({ face: "working" }));
    expect(drawn({ eyesOpen: 0.2 })).toBe(drawn());
  });

  it("draws no face while the key hides it", () => {
    expect(drawn({ face: "happy" }, { ...REST, faceOn: 0 })).toBe(drawn({ face: "crying" }, { ...REST, faceOn: 0 }));
  });

  it("adds a look's parts and draws them in place of nothing else", () => {
    const parts = { behind: "<g data-part=\"behind\"/>", clipped: "<g data-part=\"clipped\"/>", over: "<g data-part=\"over\"/>" };
    const plain = drawn(), worn = drawKey(REST, PAINT, "t", parts);
    for (const part of Object.values(parts)) expect(worn).toContain(part);
    expect(worn.length).toBe(plain.length + Object.values(parts).join("").length);
  });
});
