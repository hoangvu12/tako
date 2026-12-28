import { rmSync } from "node:fs";
import { beforeEach, expect, it } from "vite-plus/test";

import { DATA_DIR } from "./config.ts";
import { watchUnseenLearnings } from "./learnings-unseen.ts";
import { botScope, heldFacts, insertFact, keepQuarantined, personForgets, userScope } from "./memory-library.ts";
import { closeMessageDb } from "./message-db.ts";

type Bot = { id: string; learningsUnseen?: true; learningsWaiting?: number };
let bots: Bot[];
let start: () => void;
let tellBot: (botId: string) => void;
let seen: (botId: string) => void;

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
  bots = [{ id: "scout" }, { id: "ledger" }];
  const listeners: Array<(change: { type: string; botId: string }) => void> = [];
  tellBot = (botId) => listeners.forEach((listener) => listener({ type: "bot", botId }));
  const store = { bots, onChange: (listener: (typeof listeners)[number]) => listeners.push(listener), bot: (id: string) => bots.find((one) => one.id === id), patchBot: (id: string, patch: object) => { Object.assign(bots.find((one) => one.id === id)!, patch); tellBot(id); } };
  start = () => { seen = watchUnseenLearnings(store, "owner").seen; };
  start();
});

const unseen = () => bots.filter((bot) => bot.learningsUnseen).map((bot) => bot.id);
const waiting = () => bots.map((bot) => bot.learningsWaiting);
const hold = (text: string) => insertFact(botScope("scout"), { type: "world", meta: { kind: "person", name: "Sally Kim" }, text, writer: { id: "scout", name: "Scout" }, source: "web", state: "quarantine" });

it("marks the bot that held something back until the person has looked, and again for the next thing", () => {
  insertFact(botScope("scout"), { type: "behavior", meta: {}, text: "Write prices in euros", writer: null });
  expect(unseen()).toEqual([]);
  hold("Sally Kim moved her practice to Porto");
  expect(unseen()).toEqual(["scout"]);
  seen("scout");
  expect(unseen()).toEqual([]);
  expect(heldFacts([botScope("scout")])).toHaveLength(1);
  hold("Sally Kim now leads the clinic");
  expect(unseen()).toEqual(["scout"]);
});

it("drops the mark when nothing waits any more, however the last thing was answered", () => {
  const porto = hold("Sally Kim moved her practice to Porto");
  const clinic = hold("Sally Kim now leads the clinic");
  keepQuarantined([botScope("scout")], porto.id);
  expect(unseen()).toEqual(["scout"]);
  personForgets([botScope("scout")], [clinic.id]);
  expect(unseen()).toEqual([]);
});

it("drops the mark and the count when the person approves the last thing that waited", () => {
  const porto = hold("Sally Kim moved her practice to Porto");
  keepQuarantined([botScope("scout")], porto.id);
  expect(unseen()).toEqual([]);
  expect(waiting()).toEqual([undefined, undefined]);
});

it("counts what waits for each bot, looked at or not, and what is about the person for every bot", () => {
  const porto = hold("Sally Kim moved her practice to Porto");
  hold("Sally Kim now leads the clinic");
  seen("scout");
  expect(waiting()).toEqual([2, undefined]);
  insertFact(userScope("owner"), { type: "user_profile", meta: {}, text: "Prefers trains to planes", writer: { id: "scout", name: "Scout" }, source: "web", state: "quarantine" });
  expect(waiting()).toEqual([3, 1]);
  personForgets([botScope("scout")], [porto.id]);
  expect(waiting()).toEqual([2, 1]);
});

it("has the count right from the start for things that already waited", () => {
  hold("Sally Kim moved her practice to Porto");
  bots[0]!.learningsWaiting = undefined;
  bots[1]!.learningsWaiting = 4;
  start();
  expect(waiting()).toEqual([1, undefined]);
});

it("counts for a bot made later what already waits about the person", () => {
  insertFact(userScope("owner"), { type: "user_profile", meta: {}, text: "Prefers trains to planes", writer: { id: "scout", name: "Scout" }, source: "web", state: "quarantine" });
  bots.push({ id: "atlas" });
  tellBot("atlas");
  expect(waiting()).toEqual([1, 1, 1]);
});
