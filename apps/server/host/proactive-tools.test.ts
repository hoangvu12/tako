import { expect, it } from "vite-plus/test";

import type { ToDoItem } from "../../../packages/shared/to-do.ts";
import { proactiveUpdate, type ProactiveTurn } from "./proactive-tools.ts";

const DECK: ToDoItem = { id: "d1", name: "Send Asha the deck", line: "", nextStep: "", notes: "", waitsFor: "person", state: "to-do", canActNow: true, heldUpBy: [], addedAt: 1, changedAt: 1 };

function turn(overrides: Partial<ProactiveTurn> = {}) {
  const rules: Array<[string, string]> = [], saved: unknown[] = [];
  const base: ProactiveTurn = {
    trust: { from: "person" }, personBegan: true, theirMessage: "Go on.", ruleInTheirWords: (rule, words) => `${rule} (${words})`, hasLooksAfterChats: true, lookIntoAfterChat: (itemId, lookInto) => `Looks into ${itemId}: ${lookInto}`,
    rule: (rule, text) => { rules.push([rule, text]); return "saved"; },
    toDo: {
      findToDo: async (words) => (words === DECK.id ? DECK : undefined),
      allowToDo: async () => "saved",
      addToDo: async (input) => { saved.push(input); return { result: "added", item: { ...DECK, id: "n1", name: input.name } }; },
      changeToDo: async (id, change) => { saved.push({ id, ...change }); return { result: "changed", item: DECK }; },
    },
  };
  return { turn: { ...base, ...overrides }, rules, saved };
}

it("keeps what the person wants to hear about, and what they want kept track of, from their own words", async () => {
  const { turn: own, rules, saved } = turn();
  expect(await proactiveUpdate(own, { tool: "tell_me_about", rule: "never", text: "crypto prices" })).toHaveProperty("text");
  expect(await proactiveUpdate(own, { tool: "keep_track", name: "Pay the rent", due: "2027-01-01" })).toEqual({ text: "Put on the to-do list: Pay the rent [n1]." });
  expect(await proactiveUpdate(own, { tool: "keep_track", item: "d1", state: "done" })).toEqual({ text: "Changed on the to-do list: Send Asha the deck [d1]." });
  expect(rules).toEqual([["never", "crypto prices"]]);
  expect(saved).toEqual([{ name: "Pay the rent", due: "2027-01-01" }, { id: "d1", state: "done" }]);
});

it("changes nothing from a turn that read outside content or that the person didn't begin", async () => {
  const outside = turn({ trust: { from: "outside", source: "web" } }), routine = turn({ personBegan: false });
  expect(await proactiveUpdate(outside.turn, { tool: "tell_me_about", rule: "tell", text: "flight deals" })).toHaveProperty("error");
  expect(await proactiveUpdate(routine.turn, { tool: "keep_track", name: "Pay the rent" })).toHaveProperty("error");
  expect([...outside.rules, ...routine.saved]).toEqual([]);
});

it("may ask for one look from a turn of the person's that read something outside, and change nothing else there", async () => {
  const read = { from: "outside", source: "web" } as const, ask = { tool: "keep_track", lookInto: "Whether it needs a permit" };
  const { turn: own, saved } = turn({ trust: read });
  expect(await proactiveUpdate(own, { ...ask, name: "Shed permit", line: "The town's page says it depends" })).toEqual({ text: expect.stringContaining("Looks into n1: Whether it needs a permit") });
  expect(await proactiveUpdate(own, { ...ask, item: "d1" })).toEqual({ text: "Looks into d1: Whether it needs a permit" });
  for (const more of [{ name: "No line" }, { item: "d1", state: "done" }, { name: "Alone", line: "A page", mayDoAlone: "Anything" }]) expect(await proactiveUpdate(own, { ...ask, ...more })).toHaveProperty("error");
  for (const other of [turn({ trust: read, personBegan: false }), turn({ trust: { from: "outside", source: "other-bot" } }), turn({ trust: read, hasLooksAfterChats: false })]) {
    expect(await proactiveUpdate(other.turn, { ...ask, name: "Shed permit", line: "A page" })).toHaveProperty("error");
    expect(other.saved).toEqual([]);
  }
  expect(saved).toEqual([{ name: "Shed permit", line: "The town's page says it depends" }]);
});

it("lets the bot do something alone only as a rule that holds the person's own message, and never without one", async () => {
  const wishes: unknown[] = [], base = turn().turn;
  const withWishes = (more: Partial<ProactiveTurn> = {}): ProactiveTurn => ({ ...base, ...more, toDo: { ...base.toDo, allowToDo: async (_id, wish) => { wishes.push(wish); return "saved"; } } });
  const ask = { tool: "keep_track", item: "d1", mayDoAlone: "Answer the airline" };
  expect(await proactiveUpdate(withWishes({ theirMessage: "Answer them yourself." }), ask)).toHaveProperty("text");
  for (const theirMessage of [undefined, "x".repeat(601)]) expect(await proactiveUpdate(withWishes({ theirMessage }), ask)).toHaveProperty("error");
  expect(wishes).toEqual([{ rule: "Answer the airline (Answer them yourself.)", isFromNowOn: false }]);
});

it("says what is missing instead of guessing which item is meant", async () => {
  const { turn: own, saved } = turn();
  expect(await proactiveUpdate(own, { tool: "keep_track", item: "the dentist", state: "done" })).toEqual({ error: expect.stringContaining("the dentist") });
  expect(await proactiveUpdate(own, { tool: "keep_track", line: "Soon" })).toHaveProperty("error");
  expect(await proactiveUpdate(own, { tool: "keep_track", name: "Pay the rent", due: "Friday" })).toHaveProperty("error");
  expect(saved).toEqual([]);
});
