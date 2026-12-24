import { describe, expect, it } from "vite-plus/test";
import { BAR, contains, SHADOW_ROOM, placeBar } from "./placement.mjs";

const WORK = { x: 0, y: 0, width: 1920, height: 1040 };
const onScreen = ({ window, bar }, height = BAR.height) => ({ x: window.x + bar.x, y: window.y + bar.fixedEdge - (bar.up ? height : 0) });

describe("where the bar stands", () => {
  it("is centred in the upper part of the screen until something is picked", () => {
    const place = placeBar(WORK, null);
    expect(onScreen(place)).toEqual({ x: 648, y: 270 });
    expect(place.bar.up).toBe(false);
  });

  it("is under the pick, in line with its outline", () => {
    expect(onScreen(placeBar(WORK, { x: 401.5, y: 300, width: 200, height: 40 }))).toEqual({ x: 400, y: 352 });
  });

  it("never covers a pick that leaves room beside it, however long the text", () => {
    for (const pick of [{ x: 400, y: 480, width: 200, height: 420 }, { x: 400, y: 300, width: 200, height: 460 }]) {
      const place = placeBar(WORK, pick), { y } = onScreen(place, BAR.tallest);
      expect(y >= pick.y + pick.height || y + BAR.tallest <= pick.y, JSON.stringify({ pick, place })).toBe(true);
    }
  });

  it("keeps the bar and its chat on the pick's own screen, wherever the pick is", () => {
    for (const work of [WORK, { x: -1280, y: 120, width: 1280, height: 680 }, { x: 1920, y: 0, width: 1024, height: 728 }]) {
      for (let across = 0; across <= 1; across += 0.1) for (let down = 0; down <= 1; down += 0.1) for (const height of [20, 300, work.height]) {
        const pick = { x: work.x + across * work.width - 30, y: work.y + down * (work.height - height), width: 90, height };
        const place = placeBar(work, pick), { window, chat } = place, where = JSON.stringify({ work, pick, place });
        for (const barHeight of [BAR.height, BAR.tallest]) {
          const bar = onScreen(place, barHeight), chatTop = chat.up ? bar.y + barHeight - chat.height : bar.y;
          expect(contains(work, bar) && contains(work, { x: bar.x + BAR.width, y: bar.y + barHeight }), where).toBe(true);
          expect(chatTop >= work.y && chatTop + chat.height <= work.y + work.height, where).toBe(true);
          expect(Math.min(bar.y, chatTop) - SHADOW_ROOM, where).toBeGreaterThanOrEqual(window.y);
          expect(Math.max(bar.y + barHeight, chatTop + chat.height) + SHADOW_ROOM, where).toBeLessThanOrEqual(window.y + window.height);
        }
        expect(chat.height, where).toBeGreaterThanOrEqual(300);
        expect(chat.x).toBeGreaterThanOrEqual(SHADOW_ROOM);
        expect(window.x + chat.x + 625).toBeLessThanOrEqual(work.x + work.width);
      }
    }
  });
});
