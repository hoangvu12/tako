import { describe, expect, it } from "vite-plus/test";
import { changeJob, ferryJob, sharedPartsJob, stepsOf, teamJob } from "../../../../../../scripts/testing/design-jobs";
import type { Design, DesignNode } from "../../../../../../packages/shared/design/design";
import { changedNodes, designWithout, isPlaying, PART_MS, playIn, shownAt, type Play } from "./playback";
import { momentsOf } from "@/components/organisms/designs/testing/played-job";

const frame = (id: string, children: string[], look: Partial<DesignNode> = {}): DesignNode => ({ id, type: "frame", ...look, children });
const text = (id: string, look: Partial<DesignNode> = {}): DesignNode => ({ id, type: "text", text: id, ...look });
const designOf = (revision: number, ...nodes: DesignNode[]): Design =>
  ({ v: 1, id: "design", botId: "bot", name: "Trips", revision, createdAt: 0, updatedAt: 0, screens: ["screen"], nodes: Object.fromEntries(nodes.map((node) => [node.id, node])) });
const still = (design: Design): Play => ({ design, parts: [], since: 0 });
const land = (play: Play, after: Design, now: number, atOnce = false) => playIn(play, after, [{ worker: "bot", nodes: changedNodes(play.design, after) }], now, atOnce);
const opacities = (design: Design, ids: string[]) => ids.map((id) => design.nodes[id]!.opacity ?? 1);

const rows = (count: number) => Array.from({ length: count }, (_, place) => `row${place}`);
const empty = designOf(1, frame("screen", []));
const withRows = (count: number, revision = 2) => designOf(revision, frame("screen", rows(count)), ...rows(count).map((id) => text(id)));

function endOf(play: Play): number {
  let now = play.since;
  while (isPlaying(play, now)) now += 1;
  return now;
}

describe("playing a block in", () => {
  it("shows one part after the other, about 70 ms apart", () => {
    const play = land(still(empty), withRows(5), 1000);
    const cameUp = rows(5).map((id) => {
      let now = 1000;
      while (opacities(shownAt(play, now), [id])[0] === 0) now += 1;
      return now;
    });
    expect(cameUp[0]! - 1000).toBeLessThan(250);
    for (const [turn, at] of cameUp.slice(1).entries()) expect(Math.abs(at - cameUp[turn]! - PART_MS)).toBeLessThanOrEqual(1);
  });

  it("joins a block that lands while the one before still plays, and ends on the server's Design", () => {
    const first = withRows(12), second = withRows(20, 3);
    const both = land(land(still(empty), first, 0), second, 400);
    const shown = opacities(shownAt(both, 420), rows(20));
    expect(shown[0]).toBeGreaterThan(0);
    expect(shown[11]).toBe(0);
    expect(shown[12]).toBe(0);
    expect(endOf(both)).toBeLessThan(400 + 20 * PART_MS + 300);
    expect(shownAt(both, endOf(both))).toBe(second);
  });

  it("never falls seconds behind, however much lands", () => {
    let play = still(empty);
    for (let block = 1; block <= 6; block += 1) play = land(play, withRows(block * 150, block + 1), block * 300);
    expect(endOf(play) - 6 * 300).toBeLessThan(2000);
    expect(shownAt(play, endOf(play))).toBe(play.design);
  });

  it("keeps a changed part as it was until its turn", () => {
    const before = designOf(1, frame("screen", ["title", "photo"]), text("title", { color: "#000000" }), frame("photo", [], { background: "#ffffff" }));
    const after = designOf(2, frame("screen", ["title", "photo"]), text("title", { color: "#ff0000" }), frame("photo", [], { background: "#0000ff" }));
    const play = land(still(before), after, 0);
    expect(shownAt(play, 100).nodes.title!.color).toBe("#000000");
    expect(shownAt(play, 230).nodes.title!.color).toBe("#ff0000");
    expect(shownAt(play, 230).nodes.photo!.background).toBe("#ffffff");
    expect(shownAt(play, endOf(play))).toBe(after);
  });

  it("forgets a part that is deleted before its turn", () => {
    const after = designOf(3, frame("screen", ["row0"]), text("row0"));
    const play = land(land(still(empty), withRows(8), 0), after, 100);
    expect(Object.keys(shownAt(play, 120).nodes)).toEqual(["screen", "row0"]);
    expect(shownAt(play, endOf(play))).toBe(after);
  });

  it("plays the first block over from the empty Screens for a card that came up with it", () => {
    const design = withRows(3), before = designWithout(design, [{ nodes: design.nodes, screens: ["screen"] }]);
    const play = playIn({ design: before, parts: [] }, design, [{ worker: "bot", nodes: Object.keys(design.nodes) }], 0, false);
    expect(opacities(shownAt(play, 0), rows(3))).toEqual([0, 0, 0]);
    expect(shownAt(play, endOf(play))).toBe(design);
  });

  it("shows everything at once with reduced motion", () => {
    const after = withRows(9);
    expect(shownAt(land(still(empty), after, 500, true), 500)).toBe(after);
  });

  it("plays a new placement of a Shared part as one part, and a change of the part or of a named value in every placement", () => {
    const moments = [...momentsOf(sharedPartsJob("design", "bot"), 40)];
    const [, placed, taller, recolored] = stepsOf(sharedPartsJob("design", "bot")).map(({ at }) => at) as [number, number, number, number];
    const playedFrom = (from: number) => {
      const { play } = moments.find(({ now }) => now >= from + 40)!, { nodes } = play.design;
      return play.parts.filter((part) => part.at >= from).map(({ screen, isNew, id }) => [nodes[screen]!.name, isNew, nodes[id]!.name]);
    };
    const buttonsAt = (from: number) => {
      const { play, now } = moments.find((moment) => moment.now >= from)!;
      return Object.values(shownAt(play, now).nodes).filter(({ name }) => name === "Button").map(({ height, background, borderRadius }) => [height, background, borderRadius]);
    };
    expect(playedFrom(placed)).toEqual([["Today", true, "Button"], ["Tickets", true, "Button"]]);
    expect(playedFrom(taller)).toEqual([["Today", false, "Button"], ["Tickets", false, "Button"]]);
    expect(buttonsAt(taller)).toEqual([[54, "#0b6e8f", 27], [54, "#0b6e8f", 12]]);
    expect(buttonsAt(recolored)).toEqual([[72, "#0b6e8f", 27], [72, "#0b6e8f", 12]]);
    expect(buttonsAt(recolored + 1000)).toEqual([[72, "#f26a4b", 27], [72, "#f26a4b", 12]]);
  });

  const ferry = ferryJob("design", "bot");
  it.each([ferry, teamJob("design", "bot"), sharedPartsJob("design", "bot"), changeJob(stepsOf(ferry).findLast(({ block }) => block)!.block!.design)])("always has every part in one place, and ends on the server's Design: $name", (job) => {
    let last: { shown: Design; server: Design } | undefined;
    for (const { now, play } of momentsOf(job, 40)) {
      const shown = shownAt(play, now), seen: string[] = [];
      const visit = (id: string) => { seen.push(shown.nodes[id]!.id); shown.nodes[id]!.children?.forEach(visit); };
      shown.screens.forEach(visit);
      expect(new Set(seen).size).toBe(seen.length);
      last = { shown, server: play.design };
    }
    expect(last!.shown).toBe(last!.server);
  });
});
