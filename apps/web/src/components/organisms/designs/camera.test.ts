import { describe, expect, it } from "vite-plus/test";
import { changeJob, ferryJob, sharedPartsJob, stepsOf, teamJob } from "../../../../../../scripts/testing/design-jobs";
import { cameraOn, follow, showsAll, type Camera } from "./camera";
import { around } from "./canvas-view";
import type { DesignBox } from "./renderer";
import { momentsOf } from "@/components/organisms/designs/testing/played-job";

const STAGE = { width: 480, height: 300 };
const TICK_MS = 120;
const BETWEEN_MOVES_MS = 2400;
const QUIET_BEFORE_GOING_BACK_MS = 3200;
const SCREENS = new Map<string, DesignBox>(["a", "b", "c", "d", "e", "f"].map((id, place) => [id, { x: place * 470, y: 0, w: 390, h: 844 }]));
const boxOf = (...ids: string[]) => around(ids.map((id) => SCREENS.get(id)!));
const every = (ms: number, screens: string[], from: number, until: number, worker = "bot") =>
  Array.from({ length: Math.ceil((until - from) / ms) }, (_, turn) => ({ worker, screen: screens[turn % screens.length]!, at: from + turn * ms }));

interface Move { at: number; to: DesignBox }

function watch(parts: ReturnType<typeof every>, until: number, endsAt = Infinity): Move[] {
  const moves: Move[] = [];
  let camera = cameraOn(boxOf(...SCREENS.keys()), 0);
  for (let now = TICK_MS; now < until; now += TICK_MS) {
    const next = follow(camera, { parts: parts.filter(({ at }) => at <= now), boxes: SCREENS, isOver: now >= endsAt, stage: STAGE }, now);
    if (next !== camera) moves.push({ at: now, to: next.box });
    camera = next;
  }
  return moves;
}

describe("the card's camera", () => {
  it("goes to the Screen that is being drawn and stays there", () => {
    const moves = watch(every(300, ["b"], 0, 12_000), 12_000);
    expect(moves.map(({ to }) => to)).toEqual([boxOf("b")]);
  });

  it("shows both Screens when the work jumps back and forth", () => {
    const moves = watch(every(700, ["a", "c"], 0, 12_000), 12_000);
    expect(moves.map(({ to }) => to)).toEqual([boxOf("a", "c")]);
  });

  it("shows both workers when they are far apart", () => {
    const moves = watch([...every(500, ["a"], 0, 9_000), ...every(650, ["f"], 0, 9_000, "helper")], 9_000);
    expect(moves).toEqual([]);
  });

  it("keeps a worker in view who pauses while another draws on", () => {
    const moves = watch([...every(300, ["a"], 0, 9_000), ...every(4_000, ["f"], 0, 9_000, "helper")].toSorted((a, b) => a.at - b.at), 9_000);
    expect(moves).toEqual([]);
  });

  it("goes back to the whole Design once nothing has happened for a while", () => {
    const work = every(300, ["b"], 0, 5_000), last = work.at(-1)!.at;
    const [, back, ...more] = watch(work, 20_000);
    expect(back!.to).toEqual(boxOf(...SCREENS.keys()));
    expect(back!.at - last).toBeGreaterThan(QUIET_BEFORE_GOING_BACK_MS);
    expect(back!.at - last).toBeLessThanOrEqual(QUIET_BEFORE_GOING_BACK_MS + TICK_MS);
    expect(more).toEqual([]);
  });

  it("doesn't move while a whole block plays in over all Screens", () => {
    const start: Camera = cameraOn(boxOf(...SCREENS.keys()), -BETWEEN_MOVES_MS);
    const parts = [...SCREENS.keys()].flatMap((screen, place) => every(20, [screen], place * 200, place * 200 + 200));
    for (let now = 0; now < 1200; now += TICK_MS) expect(follow(start, { parts, boxes: SCREENS, isOver: false, stage: STAGE }, now)).toBe(start);
  });

  it("waits with going back to the whole Design when the job ends right after a move", () => {
    const [first, back] = watch(every(300, ["b"], 0, 3_000), 10_000, 2_700);
    expect(first!.at).toBeLessThan(2_700);
    expect(back!.to).toEqual(boxOf(...SCREENS.keys()));
    expect(back!.at - first!.at).toBeGreaterThanOrEqual(BETWEEN_MOVES_MS);
  });

  const ferry = ferryJob("design", "bot");
  it.each([ferry, teamJob("design", "bot"), sharedPartsJob("design", "bot"), changeJob(stepsOf(ferry).findLast(({ block }) => block)!.block!.design)])("never hurries on a recorded job, and ends on all its Screens: $name", (job) => {
    const movedAt: number[] = [];
    let camera: Camera | undefined, isWhole = false;
    for (const { now, play, boxes, isOver } of momentsOf(job)) {
      const next: Camera = camera ? follow(camera, { parts: play.parts, boxes, isOver, stage: STAGE }, now) : cameraOn(around(boxes.values()), now);
      if (camera && next !== camera) movedAt.push(now);
      camera = next;
      isWhole = showsAll(camera, boxes);
    }
    for (const [turn, at] of movedAt.entries()) expect(at - (movedAt[turn - 1] ?? 0)).toBeGreaterThanOrEqual(BETWEEN_MOVES_MS);
    expect(isWhole).toBe(true);
  });
});
