import { rmSync } from "node:fs";
import { beforeEach, expect, it } from "vite-plus/test";

import { DATA_DIR } from "./config.ts";
import { watchUnseenLearnings } from "./learnings-unseen.ts";
import { botScope, heldFacts, insertFact, keepQuarantined, personForgets } from "./memory-library.ts";
import { closeMessageDb } from "./message-db.ts";

type Bot = { id: string; learningsUnseen?: true };
let bots: Bot[];
let seen: (botId: string) => void;

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
  bots = [{ id: "scout" }, { id: "ledger" }];
  const store = { bots, bot: (id: string) => bots.find((one) => one.id === id), patchBot: (id: string, patch: object) => Object.assign(bots.find((one) => one.id === id)!, patch) };
  seen = watchUnseenLearnings(store, "owner").seen;
});

const unseen = () => bots.filter((bot) => bot.learningsUnseen).map((bot) => bot.id);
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
