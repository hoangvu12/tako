import { expect, it } from "vite-plus/test";

import type { ToDoItem } from "../../../packages/shared/to-do.ts";
import { proactiveUpdate, type ProactiveTurn } from "./proactive-tools.ts";

const DECK: ToDoItem = { id: "d1", name: "Send Asha the deck", line: "", nextStep: "", notes: "", waitsFor: "person", state: "to-do", canActNow: true, heldUpBy: [], addedAt: 1, changedAt: 1 };

function turn(overrides: Partial<ProactiveTurn> = {}) {
  const rules: Array<[string, string]> = [], saved: unknown[] = [];
  const base: ProactiveTurn = {
    trust: { from: "person" }, personBegan: true, theirMessage: undefined,
    rule: (rule, text) => { rules.push([rule, text]); return "saved"; },
    toDo: {
      findToDo: async (words) => (words === DECK.id ? DECK : undefined),
      allowToDo: async () => {},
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

it("says what is missing instead of guessing which item is meant", async () => {
  const { turn: own, saved } = turn();
  expect(await proactiveUpdate(own, { tool: "keep_track", item: "the dentist", state: "done" })).toEqual({ error: expect.stringContaining("the dentist") });
  expect(await proactiveUpdate(own, { tool: "keep_track", line: "Soon" })).toHaveProperty("error");
  expect(await proactiveUpdate(own, { tool: "keep_track", name: "Pay the rent", due: "Friday" })).toHaveProperty("error");
  expect(saved).toEqual([]);
});
