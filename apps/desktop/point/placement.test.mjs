import { describe, expect, it } from "vite-plus/test";
import { BAR, contains, MARGIN, placeBar } from "./placement.mjs";

const WORK = { x: 0, y: 0, width: 1920, height: 1040 };
const onScreen = ({ window, y, up, bar }) => ({ x: window.x + bar.x, y: window.y + y - (up ? BAR.height : 0) });

describe("where the bar stands", () => {
  it("is centred in the upper part of the screen until something is picked", () => {
    const place = placeBar(WORK, null);
    expect(onScreen(place)).toEqual({ x: (WORK.width - BAR.homeWidth) / 2, y: 270 });
    expect(place.up).toBe(false);
  });

  it("is under the pick, in line with its outline", () => {
    expect(onScreen(placeBar(WORK, { x: 401.5, y: 300, width: 200, height: 40 }))).toEqual({ x: 400, y: 352 });
  });

  it("is above a pick that leaves no room below, and grows upward there", () => {
    const pick = { x: 400, y: 700, width: 200, height: 320 };
    const place = placeBar(WORK, pick);
    expect(onScreen(place).y + BAR.height).toBeLessThan(pick.y);
    expect(place.up).toBe(true);
  });

  it("keeps the bar and its chat on the pick's own screen, wherever the pick is", () => {
    for (const work of [WORK, { x: -1280, y: 120, width: 1280, height: 680 }, { x: 1920, y: 0, width: 1024, height: 728 }]) {
      for (let across = 0; across <= 1; across += 0.1) for (let down = 0; down <= 1; down += 0.1) for (const height of [20, 300, work.height]) {
        const pick = { x: work.x + across * work.width - 30, y: work.y + down * (work.height - height), width: 90, height };
        const place = placeBar(work, pick), { window, chat, up, y } = place, bar = onScreen(place);
        const chatTop = window.y + y - (up ? chat.height : 0);
        expect(contains(work, bar) && contains(work, { x: bar.x + BAR.width, y: bar.y + BAR.height }), JSON.stringify({ work, pick, place })).toBe(true);
        expect(chatTop, JSON.stringify({ work, pick, place })).toBeGreaterThanOrEqual(work.y);
        expect(chatTop + chat.height).toBeLessThanOrEqual(work.y + work.height);
        expect(chat.x).toBeGreaterThanOrEqual(MARGIN);
        expect(window.x + chat.x + 625).toBeLessThanOrEqual(work.x + work.width);
      }
    }
  });
});
