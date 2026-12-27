import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../../config.ts";
import type { PastLines } from "./contract.ts";
import { lookInHistory } from "./history.ts";
import { DAY, lookUpScene, MINUTE, NOW } from "./testing.ts";

type Scene = ReturnType<typeof lookUpScene>;

async function search(scene: Scene, args: Record<string, unknown>): Promise<PastLines> {
  const answer = await lookInHistory.answer(args, scene.call, scene.readers);
  if ("refused" in answer) throw new Error(answer.refused);
  return answer;
}

function longHistory() {
  const scene = lookUpScene();
  const { bot, openChat, say, holdCall } = scene;
  const trip = openChat("Trip to Lisbon");
  say(trip, "user", "Which hotel did we settle on?", NOW - 9 * DAY);
  say(trip, "bot", "The **Harbour Inn**, two nights, 140 euros each.", NOW - 9 * DAY + MINUTE);
  say(trip, "user", "Great, book it.", NOW - 9 * DAY + 2 * MINUTE);
  holdCall(trip, "call-old", [["person", "Is the Harbour Inn near the station?"], ["bot", "Yes, the Harbour Inn is five minutes on foot."]], NOW - 7 * DAY);
  say(bot.threadId, "user", "Remind me to pack for the Harbour Inn.", NOW - DAY);
  return { ...scene, trip };
}

describe("looking in what was said before", () => {
  it("finds a line in this chat, in another chat and on an earlier call, newest first, with who said it and the lines around it", async () => {
    const scene = longHistory();
    const { found, hasMore } = await search(scene, { words: "Harbour Inn" });
    expect(found.map(({ place, speaker, words }) => [place, speaker, words])).toEqual([
      ["this chat", "the user", "Remind me to pack for the Harbour Inn."],
      ["an earlier call", "you", "Yes, the Harbour Inn is five minutes on foot."],
      ["an earlier call", "the user", "Is the Harbour Inn near the station?"],
      ['the chat "Trip to Lisbon"', "you", "The Harbour Inn, two nights, 140 euros each."],
    ]);
    expect(found[3]).toMatchObject({ date: "2026-05-11 15:01, 9 days ago", previous: "the user: Which hotel did we settle on?", next: "the user: Great, book it." });
    expect(hasMore).toBe(false);
  });

  it("keeps to this chat, or to other chats and calls, or to the days asked for", async () => {
    const scene = longHistory();
    const places = async (args: Record<string, unknown>) => (await search(scene, { words: "Harbour Inn", ...args })).found.map(({ place }) => place);
    expect(await places({ within: "chat" })).toEqual(["this chat"]);
    expect(await places({ within: "past" })).toEqual(["an earlier call", "an earlier call", 'the chat "Trip to Lisbon"']);
    expect(await places({ firstDay: "2026-05-13", lastDay: "2026-05-13" })).toEqual(["an earlier call", "an earlier call"]);
    expect(await places({ lastDay: "2026-05-12" })).toEqual(['the chat "Trip to Lisbon"']);
  });

  it("reaches nothing from before the person cleared the chat, not even beside a line it finds", async () => {
    const scene = lookUpScene();
    const { bot, store, say } = scene;
    const old = say(bot.threadId, "user", "The wedding is in June.", NOW - 2 * DAY);
    store.appendMessage(bot.threadId, { role: "bot", kind: "compaction", compaction: { summary: "", firstKeptId: "", foldedThroughId: old, tokensBefore: 0, by: "person", cleared: true }, at: NOW - DAY });
    say(bot.threadId, "user", "Is the wedding list done?", NOW - MINUTE);
    const { found } = await search(scene, { words: "wedding" });
    expect(found.map(({ words, previous }) => [words, previous])).toEqual([["Is the wedding list done?", undefined]]);
  });

  it("leaves out a call the person went back to before, as it does the messages after that point", async () => {
    const scene = lookUpScene();
    const { bot, store, say, holdCall } = scene;
    const asked = say(bot.threadId, "user", "Plan the garden.", NOW - 3 * DAY);
    holdCall(bot.threadId, "call-undone", [["person", "Plant the tulips by the fence."]], NOW - 2 * DAY);
    say(bot.threadId, "bot", "The tulips are ordered.", NOW - DAY);
    expect((await search(scene, { words: "tulips" })).found).toHaveLength(2);
    store.branchMessage(bot.threadId, asked, "Plan the kitchen.");
    expect((await search(scene, { words: "tulips" })).found).toEqual([]);
  });

  it("opens a line only inside the place and the days asked for", async () => {
    const scene = longHistory();
    const { found } = await search(scene, { words: "Harbour Inn", within: "past" });
    const open = found[0]!.id;
    const opening = (args: Record<string, unknown>) => lookInHistory.answer({ words: "Harbour Inn", open, ...args }, scene.call, scene.readers);
    const refused = { refused: expect.any(String) };
    expect(await opening({ within: "past", firstDay: "2026-05-13", lastDay: "2026-05-13" })).toMatchObject({ found: [{ id: open }] });
    expect(await opening({ within: "chat" })).toEqual(refused);
    expect(await opening({ firstDay: "2026-05-14" })).toEqual(refused);
    expect(await opening({ firstDay: "soon" })).toEqual(refused);
    expect(await opening({ firstDay: "2026-05-14", lastDay: "2026-05-12" })).toEqual(refused);
    expect(await opening({ firstDay: "2026-02-30" })).toEqual(refused);
  });

  it("finds and opens nothing in a chat the bot may not recall from, nor on a call held there", async () => {
    const scene = longHistory();
    const { found } = await search(scene, { words: "Harbour Inn", within: "past" });
    const every = scene.readers.visibleThreads;
    scene.readers.visibleThreads = (call) => every(call).filter(({ threadId }) => threadId !== scene.trip);
    expect((await search(scene, { words: "Harbour Inn" })).found.map(({ place }) => place)).toEqual(["this chat"]);
    for (const { id: open } of found) {
      expect(await lookInHistory.answer({ words: "Harbour Inn", open }, scene.call, scene.readers)).toEqual({ refused: expect.any(String) });
    }
  });

  it("puts a line with every word above a newer one with half of them", async () => {
    const scene = lookUpScene();
    scene.holdCall(scene.bot.threadId, "call-old", [["person", "The garage code is 4417."], ["person", "The garage needs paint."]], NOW - DAY);
    expect((await search(scene, { words: "garage code" })).found.map(({ words }) => words)).toEqual(["The garage code is 4417.", "The garage needs paint."]);
  });

  it("leaves out this very call and every call and chat of another bot", async () => {
    const scene = lookUpScene();
    const other = scene.store.createBot({ name: "Basil" });
    scene.say(other.threadId, "user", "The parcel is blue.", NOW - DAY);
    scene.holdCall(other.threadId, "call-other", [["person", "The parcel is green."]], NOW - DAY, other);
    scene.holdCall(scene.bot.threadId, "call-misplaced", [["person", "The parcel is grey."]], NOW - DAY, other);
    scene.holdCall(scene.bot.threadId, scene.call.callId, [["person", "Where is the parcel?"]], NOW);
    expect(await search(scene, { words: "parcel" })).toEqual({ found: [], hasMore: false, advice: expect.stringContaining("no record") });
    const reached = await lookInHistory.answer({ words: "parcel", open: `${other.threadId}/call-other/turn-0` }, scene.call, scene.readers);
    expect(reached).toEqual({ refused: expect.any(String) });
  });

  it("gives at most six lines, says when there are more, and holds every length", async () => {
    const scene = lookUpScene();
    for (let index = 0; index < 9; index += 1) scene.say(scene.bot.threadId, "user", `${"early filler ".repeat(300)} budget ${"late filler ".repeat(300)}`, NOW - DAY + index * MINUTE);
    const { found, hasMore } = await search(scene, { words: "budget" });
    expect(found).toHaveLength(6);
    expect(hasMore).toBe(true);
    expect(found.map(({ passage }) => passage !== undefined)).toEqual([true, true, true, true, false, false]);
    for (const line of found) {
      expect(line.words).toContain("budget");
      expect(line.words.length).toBeLessThanOrEqual(240);
      expect(line.passage?.length ?? 0).toBeLessThanOrEqual(2_000);
      expect(line.previous!.length).toBeLessThanOrEqual(160);
      expect(line.next?.length ?? 0).toBeLessThanOrEqual(160);
    }
    const opened = await search(scene, { words: "budget", open: found[5]!.id });
    expect(opened.found).toHaveLength(1);
    expect(opened.found[0]!.passage).toContain("budget");
  });

  it("masks a key somebody typed into the chat", async () => {
    const scene = lookUpScene();
    const key = `sk-ant-api03-${"a1B2c3D4".repeat(10)}`;
    scene.say(scene.bot.threadId, "user", `The spare key is ${key}`, NOW - DAY);
    const { found } = await search(scene, { words: "spare key" });
    expect(found).toHaveLength(1);
    expect(JSON.stringify(found)).not.toContain(key);
  });

  it("still finds what was said on a call whose record broke off in the middle of a line", async () => {
    const scene = longHistory();
    appendFileSync(join(DATA_DIR, "call-words", scene.trip, "call-old.jsonl"), '{"id":"turn-9","who":"person","text":"The Harb');
    expect((await search(scene, { words: "Harbour Inn", within: "past" })).found.map(({ place }) => place)).toEqual(["an earlier call", "an earlier call", 'the chat "Trip to Lisbon"']);
  });

  it.each([
    ["nothing", undefined],
    ["text that is no JSON", "{words:"],
    ["a list", ["hotel"]],
    ["no words", { within: "chat" }],
    ["words of the wrong kind", { words: 7 }],
    ["words that say nothing", { words: "what was that" }],
    ["words without end", { words: "hotel ".repeat(500) }],
    ["an unknown argument", { words: "hotel", bot: "Basil" }],
    ["an unknown place", { words: "hotel", within: "everywhere" }],
    ["a day that is none", { words: "hotel", firstDay: "soon" }],
    ["an unknown argument that holds nothing", { words: "hotel", bot: null }],
    ["a day no calendar has", { words: "hotel", firstDay: "2026-02-30" }],
    ["days the wrong way round", { words: "hotel", firstDay: "2026-05-12", lastDay: "2026-05-10" }],
    ["an id that is none", { words: "hotel", open: "../../etc/passwd" }],
  ])("refuses %s in plain words", async (_name, args) => {
    const scene = longHistory();
    expect(await lookInHistory.answer(args, scene.call, scene.readers)).toEqual({ refused: expect.stringMatching(/^Nothing was (looked up|opened): /) });
  });

  it("reads arguments a service sends as JSON text, with empty ones for what was left out", async () => {
    const scene = longHistory();
    const answer = await lookInHistory.answer('{"words":"Harbour Inn","within":"chat","open":"","firstDay":null}', scene.call, scene.readers);
    expect(answer).toMatchObject({ found: [{ place: "this chat" }] });
  });
});
