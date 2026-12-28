import { describe, expect, it } from "vite-plus/test";
import { ferryJob, sharedPartsJob, teamJob, type DesignJob } from "../../../../../../scripts/testing/design-jobs";
import { momentsOf } from "@/components/organisms/designs/testing/played-job";
import { nextWord, wantedWord, type HeldWord } from "./word";

const LONG_ENOUGH_TO_READ_MS = 900;

function wordsOver(job: DesignJob): Array<{ word: string; since: number }> {
  let held: HeldWord = { word: { says: "working" }, since: 0 };
  const said = [held];
  const names = new Map<string, string>();
  for (const { now, play, isChecking, isOver } of momentsOf(job)) {
    for (const id of play.design.screens) names.set(id, play.design.nodes[id]!.name!);
    const next = nextWord(held, wantedWord({ parts: play.parts, isChecking, state: isOver ? "done" : "working" }, now), now);
    if (next !== held) said.push(next);
    held = next;
  }
  return said.map(({ word, since }) => ({ since, word: "screen" in word ? `${word.says} ${names.get(word.screen)}` : "count" in word ? `${word.count} ${word.says}` : word.says }));
}

describe("the card's word", () => {
  it.each([ferryJob("design", "bot"), teamJob("design", "bot")])("stays long enough to read, the first one too: $name", (job) => {
    const said = wordsOver(job);
    for (const [turn, { since }] of said.slice(1).entries()) expect(since - said[turn]!.since).toBeGreaterThanOrEqual(LONG_ENOUGH_TO_READ_MS);
    expect(said.at(-1)!.word).toBe("done");
  });

  it("says what one bot is doing and where", () => {
    const said = wordsOver(ferryJob("design", "bot")).map(({ word }) => word);
    expect(said).toEqual(expect.arrayContaining(["drawing Today", "drawing Timetable", "fixing Today", "drawing Ticket", "checking", "thinking"]));
  });

  it("names a Screen with a placement while a Shared part changes", () => {
    const said = wordsOver(sharedPartsJob("design", "bot")).map(({ word }) => word);
    expect(new Set(said.filter((word) => word.startsWith("fixing ")))).toEqual(new Set(["fixing Today", "fixing Tickets"]));
  });

  it("counts the workers when helpers draw along", () => {
    const said = wordsOver(teamJob("design", "bot")).map(({ word }) => word);
    expect(said).toEqual(expect.arrayContaining(["2 together", "3 together"]));
  });
});
