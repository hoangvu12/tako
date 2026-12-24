import { describe, expect, it } from "vite-plus/test";
import { BAR, bringInto, edgesOf, edgeUnder, insetOf, placeChat, resize, seatBeside, seatWherePut, type BoxDip, type Edges, type Seat } from "./placement";

const WORK = edgesOf({ x: 0, y: 0, width: 1920, height: 1040 });
const beside = (pick: BoxDip | null, work = WORK, barHeight: number = BAR.height) => seatBeside(pick && edgesOf(pick), work, barHeight);
const chatBox = (seat: Seat, area: Edges, size = {}): Edges => {
  const { left, edge, up, width, height } = placeChat(seat, area, size);
  return { left, right: left + width, top: up ? edge - height : edge, bottom: up ? edge : edge + height };
};
const isInside = (area: Edges, box: Edges) => box.left >= area.left && box.right <= area.right && box.top >= area.top && box.bottom <= area.bottom;

describe("where the bar stands", () => {
  it("is centred in the upper part of the screen until something is picked", () => {
    expect(beside(null)).toMatchObject({ left: 648, top: 270, up: false });
  });

  it("is under the pick, in line with its outline", () => {
    expect(beside({ x: 401.5, y: 300, width: 200, height: 40 })).toMatchObject({ left: 400, top: 352, up: false });
  });

  it("never covers a pick that leaves room beside it, however long the text", () => {
    for (const pick of [{ x: 400, y: 480, width: 200, height: 420 }, { x: 400, y: 300, width: 200, height: 460 }]) {
      const { top, bottom } = beside(pick, WORK, BAR.tallest);
      expect(top >= pick.y + pick.height || bottom <= pick.y, JSON.stringify({ pick, top, bottom })).toBe(true);
    }
  });

  it("keeps the bar and its chat on the pick's own screen, wherever the pick is and whatever size the chat was given", () => {
    for (const work of [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: -1280, y: 120, width: 1280, height: 680 }, { x: 1920, y: 0, width: 1024, height: 728 }]) {
      const area = edgesOf(work);
      for (let across = 0; across <= 1; across += 0.1) for (let down = 0; down <= 1; down += 0.1) for (const height of [20, 300, work.height]) {
        const pick = { x: work.x + across * work.width - 30, y: work.y + down * (work.height - height), width: 90, height };
        for (const barHeight of [BAR.height, BAR.tallest]) {
          const bar = beside(pick, area, barHeight), where = JSON.stringify({ work, pick, bar });
          expect(isInside(area, { ...bar, right: bar.left + BAR.width }), where).toBe(true);
          for (const size of [{}, { height: 600 }, { width: 900, height: 280 }, { width: 5000, height: 5000 }]) {
            expect(isInside(area, chatBox(bar, insetOf(area), size)), where).toBe(true);
          }
          const { top, bottom } = chatBox(bar, insetOf(area));
          expect(bottom - top, where).toBeGreaterThanOrEqual(300);
        }
      }
    }
  });
});

describe("a box the person put somewhere", () => {
  const put = (left: number, top: number, height = 200, size = {}) => seatWherePut({ left, top, right: left + 625, bottom: top + height }, WORK, size);

  it("grows down where there is room and keeps its top", () => {
    expect(chatBox(put(300, 200), WORK)).toEqual({ left: 300, right: 925, top: 200, bottom: 592 });
  });

  it("grows up at the bottom of the screen and keeps its bottom", () => {
    expect(chatBox(put(300, 840), WORK)).toEqual({ left: 300, right: 925, top: 648, bottom: 1040 });
  });

  it("keeps its right edge when the bar turns into the wider chat near the right of the screen", () => {
    const bar = seatWherePut({ left: 1500, top: 200, right: 1815, bottom: 254 }, WORK, {});
    expect(chatBox(bar, WORK)).toMatchObject({ left: 1190, right: 1815 });
  });

  it("stays when the work area changes and still holds it, and otherwise comes in just far enough", () => {
    const box = { left: 1500, top: 700, right: 1900, bottom: 1000 };
    expect(bringInto({ ...WORK, bottom: 1000 }, box)).toEqual(box);
    expect(bringInto({ left: 0, top: 0, right: 1280, bottom: 680 }, box)).toEqual({ left: 880, top: 380, right: 1280, bottom: 680 });
    expect(bringInto({ left: 1920, top: 0, right: 3200, bottom: 680 }, box)).toEqual({ left: 1920, top: 380, right: 2320, bottom: 680 });
  });
});

describe("resizing", () => {
  const box = { left: 400, top: 300, right: 1000, bottom: 700 };

  it.each([
    ["n", 700, 296], ["ne", 993, 306], ["e", 1006, 500], ["se", 994, 694], ["s", 700, 706], ["sw", 405, 695], ["w", 396, 500], ["nw", 407, 307],
  ])("takes the %s edge just outside or on the box's outline", (direction, x, y) => {
    expect(edgeUnder(box, 35, x, y)).toBe(direction);
  });

  it.each([["inside", 403, 500], ["too far out", 391, 500], ["outside a round corner", 394, 294]])("takes nothing %s", (_where, x, y) => {
    expect(edgeUnder(box, 35, x, y)).toBeNull();
  });

  it("moves only the edge that is held, no smaller than the least and no further than the work area", () => {
    expect(resize(box, "w", { x: -50, y: 90 }, WORK)).toEqual({ ...box, left: 350 });
    expect(resize(box, "nw", { x: 900, y: 900 }, WORK)).toEqual({ ...box, left: 640, top: 420 });
    expect(resize(box, "se", { x: 5000, y: 5000 }, WORK)).toEqual({ ...box, right: 1920, bottom: 1040 });
  });

  it("does not grow a box that is already smaller than the least", () => {
    const small = { ...box, bottom: 480 };
    expect(resize(small, "s", { x: 0, y: -40 }, WORK)).toEqual(small);
  });
});
