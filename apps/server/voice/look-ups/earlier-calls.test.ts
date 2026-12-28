import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../../config.ts";
import type { PastLines } from "./contract.ts";
import { lookInEarlierCalls } from "./earlier-calls.ts";
import { DAY, lookUpScene, NOW } from "./testing.ts";

type Scene = ReturnType<typeof lookUpScene>;

async function search(scene: Scene, args: Record<string, unknown>): Promise<PastLines> {
  const answer = await lookInEarlierCalls.answer(args, scene.call, scene.readers);
  if ("refused" in answer) throw new Error(answer.refused);
  return answer;
}

function earlierCalls() {
  const scene = lookUpScene();
  const { bot, openChat, say, holdCall } = scene;
  const trip = openChat("Trip to Lisbon");
  say(trip, "bot", "The **Harbour Inn**, two nights, 140 euros each.", NOW - 9 * DAY);
  holdCall(trip, "call-old", [["person", "Is the Harbour Inn near the station?"], ["bot", "Yes, the Harbour Inn is five minutes on foot."]], NOW - 7 * DAY);
  say(bot.threadId, "user", "Remind me to pack for the Harbour Inn.", NOW - DAY);
  return { ...scene, trip };
}

const wordsOf = ({ found }: PastLines) => found.map(({ words }) => words);

describe("looking in what was said on earlier calls", () => {
  it("finds the spoken lines, newest first, with who said them and the line beside, and nothing that was written", async () => {
    const { found, hasMore } = await search(earlierCalls(), { words: "Harbour Inn" });
    expect(found.map(({ speaker, words }) => [speaker, words])).toEqual([
      ["you", "Yes, the Harbour Inn is five minutes on foot."],
      ["the user", "Is the Harbour Inn near the station?"],
    ]);
    expect(found[0]).toMatchObject({ previous: "the user: Is the Harbour Inn near the station?" });
    expect(hasMore).toBe(false);
  });

  it("keeps to the days asked for, also when a line is opened", async () => {
    const scene = earlierCalls();
    expect(wordsOf(await search(scene, { words: "Harbour Inn", firstDay: "2026-05-13", lastDay: "2026-05-13" }))).toHaveLength(2);
    expect(wordsOf(await search(scene, { words: "Harbour Inn", lastDay: "2026-05-12" }))).toEqual([]);
    const open = (await search(scene, { words: "Harbour Inn" })).found[0]!.id;
    const opening = (args: Record<string, unknown>) => lookInEarlierCalls.answer({ words: "Harbour Inn", open, ...args }, scene.call, scene.readers);
    expect(await opening({ firstDay: "2026-05-13", lastDay: "2026-05-13" })).toMatchObject({ found: [{ id: open }] });
    for (const days of [{ firstDay: "2026-05-14" }, { firstDay: "soon" }, { firstDay: "2026-05-14", lastDay: "2026-05-12" }, { firstDay: "2026-02-30" }]) {
      expect(await opening(days)).toEqual({ refused: expect.any(String) });
    }
  });

  it("reaches no call from before the person cleared the chat", async () => {
    const scene = lookUpScene(), { bot, store } = scene;
    scene.holdCall(bot.threadId, "call-old", [["person", "The wedding is in June."]], NOW - 2 * DAY);
    const old = store.activePath(bot.threadId).at(-1)!.id;
    store.appendMessage(bot.threadId, { role: "bot", kind: "compaction", compaction: { summary: "", firstKeptId: "", foldedThroughId: old, tokensBefore: 0, by: "person", cleared: true }, at: NOW - DAY });
    expect(wordsOf(await search(scene, { words: "wedding" }))).toEqual([]);
  });

  it("leaves out a call the person went back to before", async () => {
    const scene = lookUpScene(), { bot, store, say, holdCall } = scene;
    const asked = say(bot.threadId, "user", "Plan the garden.", NOW - 3 * DAY);
    holdCall(bot.threadId, "call-undone", [["person", "Plant the tulips by the fence."]], NOW - 2 * DAY);
    expect(wordsOf(await search(scene, { words: "tulips" }))).toHaveLength(1);
    store.branchMessage(bot.threadId, asked, "Plan the kitchen.");
    expect(wordsOf(await search(scene, { words: "tulips" }))).toEqual([]);
  });

  it("finds and opens nothing on a call held in a chat the bot may not recall from", async () => {
    const scene = earlierCalls(), { found } = await search(scene, { words: "Harbour Inn" });
    const every = scene.readers.visibleThreads;
    scene.readers.visibleThreads = (call) => every(call).filter(({ threadId }) => threadId !== scene.trip);
    expect(wordsOf(await search(scene, { words: "Harbour Inn" }))).toEqual([]);
    for (const { id: open } of found) expect(await lookInEarlierCalls.answer({ words: "Harbour Inn", open }, scene.call, scene.readers)).toEqual({ refused: expect.any(String) });
  });

  it("puts a line with every word above a newer one with half of them", async () => {
    const scene = lookUpScene();
    scene.holdCall(scene.bot.threadId, "call-old", [["person", "The garage code is 4417."], ["person", "The garage needs paint."]], NOW - DAY);
    expect((await search(scene, { words: "garage code" })).found.map(({ words }) => words)).toEqual(["The garage code is 4417.", "The garage needs paint."]);
  });

  it("leaves out this very call and every call of another bot", async () => {
    const scene = lookUpScene();
    const other = scene.store.createBot({ name: "Basil" });
    scene.holdCall(other.threadId, "call-other", [["person", "The parcel is green."]], NOW - DAY, other);
    scene.holdCall(scene.bot.threadId, "call-misplaced", [["person", "The parcel is grey."]], NOW - DAY, other);
    scene.holdCall(scene.bot.threadId, scene.call.callId, [["person", "Where is the parcel?"]], NOW);
    expect(await search(scene, { words: "parcel" })).toEqual({ found: [], hasMore: false, advice: expect.any(String) });
    const reached = await lookInEarlierCalls.answer({ words: "parcel", open: `${other.threadId}/call-other/turn-0` }, scene.call, scene.readers);
    expect(reached).toEqual({ refused: expect.any(String) });
  });

  it("gives at most six lines, says when there are more, and holds every length", async () => {
    const scene = lookUpScene();
    scene.holdCall(scene.bot.threadId, "call-old", Array.from({ length: 9 }, (): ["person", string] => ["person", `${"early filler ".repeat(300)} budget ${"late filler ".repeat(300)}`]), NOW - DAY);
    const { found, hasMore } = await search(scene, { words: "budget" });
    expect(found).toHaveLength(6);
    expect(hasMore).toBe(true);
    expect(found.map(({ passage }) => passage !== undefined)).toEqual([true, true, true, true, false, false]);
    for (const line of found) {
      expect(line.words).toContain("budget");
      expect(line.words.length).toBeLessThanOrEqual(240);
      expect(line.passage?.length ?? 0).toBeLessThanOrEqual(2_000);
      expect(line.previous?.length ?? 0).toBeLessThanOrEqual(160);
      expect(line.next?.length ?? 0).toBeLessThanOrEqual(160);
    }
    const opened = await search(scene, { words: "budget", open: found[5]!.id });
    expect(opened.found).toHaveLength(1);
    expect(opened.found[0]!.passage).toContain("budget");
  });

  it("still finds what was said on a call whose record broke off in the middle of a line", async () => {
    const scene = earlierCalls();
    appendFileSync(join(DATA_DIR, "call-words", scene.trip, "call-old.jsonl"), '{"id":"turn-9","who":"person","text":"The Harb');
    expect(wordsOf(await search(scene, { words: "Harbour Inn" }))).toHaveLength(2);
  });

  it.each([
    ["nothing", undefined],
    ["text that is no JSON", "{words:"],
    ["a list", ["hotel"]],
    ["no words", { firstDay: "today" }],
    ["words of the wrong kind", { words: 7 }],
    ["words that say nothing", { words: "what was that" }],
    ["words without end", { words: "hotel ".repeat(500) }],
    ["an unknown argument", { words: "hotel", bot: "Basil" }],
    ["a day that is none", { words: "hotel", firstDay: "soon" }],
    ["an unknown argument that holds nothing", { words: "hotel", bot: null }],
    ["a day no calendar has", { words: "hotel", firstDay: "2026-02-30" }],
    ["days the wrong way round", { words: "hotel", firstDay: "2026-05-12", lastDay: "2026-05-10" }],
    ["an id that is none", { words: "hotel", open: "../../etc/passwd" }],
  ])("refuses %s in plain words", async (_name, args) => {
    const scene = earlierCalls();
    expect(await lookInEarlierCalls.answer(args, scene.call, scene.readers)).toEqual({ refused: expect.stringMatching(/^Nothing was (looked up|opened): /) });
  });

  it("reads arguments a service sends as JSON text, with empty ones for what was left out", async () => {
    const scene = earlierCalls();
    const answer = await lookInEarlierCalls.answer('{"words":"Harbour Inn","open":"","firstDay":null}', scene.call, scene.readers);
    expect(answer).toMatchObject({ found: [{ speaker: "you" }, { speaker: "the user" }] });
  });
});
