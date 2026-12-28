import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { toDoGroup, type ToDoItem } from "../../../packages/shared/to-do.ts";
import { promisesIn } from "./old-promises.ts";
import { toDoBlock } from "./to-do-lines.ts";
import { createToDoList, type ToDoAnswer, type ToDoListStore } from "./to-do-list.ts";

const DAY = 24 * 60 * 60_000, START = Date.parse("2026-12-28T10:00:00Z");
let folder: string, now: number, list: ToDoListStore, other: ToDoListStore;

const itemOf = (answer: ToDoAnswer): ToDoItem => {
  if ("refused" in answer) throw new Error(answer.refused);
  return answer.item;
};
const names = () => list.shown().map(({ name }) => name);

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "to-do-"));
  now = START;
  [list, other] = ["here", "other"].map((name) => createToDoList({ file: join(folder, `${name}.json`), changed: () => {}, now: () => now })) as [ToDoListStore, ToDoListStore];
});
afterEach(() => { rmSync(folder, { recursive: true, force: true }); });

it("updates the item with the same name instead of adding a second, and keeps when it was added", () => {
  const { id } = itemOf(list.add({ name: "Send Asha the deck", due: "2027-01-05" }, "bot"));
  now += DAY;
  expect(list.add({ name: "send Asha the deck.", waitsFor: "person" }, "bot")).toMatchObject({ result: "changed", item: { id, due: "2027-01-05", waitsFor: "person", addedAt: START, changedAt: START + DAY } });
  now += DAY;
  expect(list.change(id, { waitsFor: "person" }, "bot")).toMatchObject({ result: "known", item: { changedAt: START + DAY } });
  expect(names()).toHaveLength(1);
});

it("keeps an item whose date passed open, and shows open ones by date before the closed ones", () => {
  itemOf(list.add({ name: "No date" }, "bot"));
  itemOf(list.add({ name: "Later", due: "2027-02-01" }, "bot"));
  itemOf(list.add({ name: "Passed", due: "2026-12-01" }, "bot"));
  list.change(itemOf(list.add({ name: "Closed", waitsFor: "other" }, "bot")).id, { state: "done" }, "bot");
  expect(names()).toEqual(["Passed", "Later", "No date", "Closed"]);
  expect(list.shown().at(-1)).toMatchObject({ state: "done", waitsFor: null });
});

it("takes a closed item off the list after seven days, and only the person opens it again by its name", () => {
  const { id } = itemOf(list.add({ name: "Refund for the keyboard" }, "bot"));
  list.change(id, { state: "done" }, "bot");
  now += 7 * DAY;
  expect(names()).toEqual(["Refund for the keyboard"]);
  now += 1;
  expect(names()).toEqual([]);
  expect(list.archive()).toMatchObject([{ id, state: "done" }]);
  expect(list.add({ name: "refund for the keyboard" }, "bot")).toMatchObject({ refused: "settled", item: { id } });
  expect(list.add({ name: "refund for the keyboard" }, "bot-they-asked")).toMatchObject({ item: { id, state: "to-do" } });
  expect(names()).toEqual(["refund for the keyboard"]);
});

it("does not take back what the person removed, unless they ask for it", () => {
  const { id } = itemOf(list.add({ name: "Newsletter offer" }, "bot"));
  list.remove(id);
  expect(names()).toEqual([]);
  expect(list.add({ name: "Newsletter offer" }, "bot")).toMatchObject({ refused: "removed" });
  expect(list.change(id, { line: "Ends today" }, "bot-they-asked")).toMatchObject({ refused: "removed" });
  expect(list.change(id, { state: "done" }, "bot-they-asked")).toMatchObject({ refused: "removed" });
  expect(names()).toEqual([]);
  expect(list.add({ name: "Newsletter offer" }, "bot-they-asked")).toMatchObject({ item: { id } });
  expect(names()).toEqual(["Newsletter offer"]);
});

it("finds an item by its id, its name or words that fit only one", () => {
  const deck = itemOf(list.add({ name: "Send Asha the deck" }, "bot"));
  itemOf(list.add({ name: "Send Raj the numbers" }, "bot"));
  for (const words of [deck.id, "send asha the DECK", "asha deck"]) expect(list.find(words)?.id, words).toBe(deck.id);
  for (const words of ["send", "dentist", ""]) expect(list.find(words), words).toBeUndefined();
});

it("joins two lists without doubles, removed ones included, and leaves none behind", () => {
  const rent = itemOf(other.add({ name: "Pay the rent" }, "bot"));
  itemOf(list.add({ name: "pay the rent", due: "2027-01-05", notes: "Account 12", heldUpBy: [itemOf(list.add({ name: "Get paid" }, "bot")).id] }, "bot"));
  list.remove(itemOf(list.add({ name: "Old offer" }, "bot")).id);
  other.takeIn(list.everything());
  expect(other.everything().map(({ name, removedAt }) => [name, removedAt !== undefined])).toEqual([["Pay the rent", false], ["Get paid", false], ["Old offer", true]]);
  expect(other.find(rent.id)).toMatchObject({ due: "2027-01-05", notes: "Account 12", canActNow: false, heldUpBy: [other.find("Get paid")!.id] });
  const once = other.everything();
  other.takeIn(list.everything());
  expect(other.everything()).toEqual(once);
  list.leave();
  expect(list.everything()).toEqual([]);
});

it("frees the next item when the one in front is done, and refuses items that wait for each other", () => {
  const date = itemOf(list.add({ name: "Choose the date" }, "bot")), prices = itemOf(list.add({ name: "Compare venue prices", heldUpBy: [date.id] }, "bot"));
  expect(prices).toMatchObject({ canActNow: false, heldUpBy: [date.id] });
  expect(list.change(date.id, { heldUpBy: [prices.id] }, "bot")).toMatchObject({ refused: "holds-itself-up" });
  expect(list.add({ name: "Book it", heldUpBy: ["nothing"] }, "bot")).toMatchObject({ refused: "unknown-item" });
  list.change(date.id, { state: "done" }, "bot");
  expect(list.find(prices.id)).toMatchObject({ canActNow: true, heldUpBy: [] });
});

it("merges a double: it leaves the list, what waited for it waits for the other, and its name leads there", () => {
  const kept = itemOf(list.add({ name: "Claim the refund" }, "bot")), double = itemOf(list.add({ name: "Get the money back" }, "bot"));
  const after = itemOf(list.add({ name: "Buy the new one", heldUpBy: [double.id] }, "bot"));
  expect(list.change(double.id, { sameAs: double.id }, "bot")).toMatchObject({ refused: "unknown-item" });
  list.change(double.id, { sameAs: kept.id }, "bot");
  expect(names()).toEqual(["Claim the refund", "Buy the new one"]);
  expect(list.archive()).toMatchObject([{ id: double.id, sameAs: kept.id, state: "dropped" }]);
  expect(list.find(after.id)?.heldUpBy).toEqual([kept.id]);
  expect(list.add({ name: "Get the money back", due: "2027-01-09" }, "bot")).toMatchObject({ result: "changed", item: { id: kept.id, due: "2027-01-09" } });
});

it("gives the kept item what only its double knew", () => {
  const kept = itemOf(list.add({ name: "Claim the refund", notes: "Order 12" }, "bot"));
  const double = itemOf(list.add({ name: "Get the money back", due: "2027-01-09", nextStep: "Fill in the form", notes: "They answer by mail", source: "Email" }, "bot"));
  expect(itemOf(list.change(double.id, { sameAs: kept.id }, "bot"))).toMatchObject({ id: kept.id, due: "2027-01-09", nextStep: "Fill in the form", notes: "Order 12\n\nThey answer by mail", source: "Email" });
});

it("frees what waited for a double of something done, and refuses a merge that makes items wait for each other", () => {
  const done = itemOf(list.add({ name: "Claim the refund" }, "bot")), double = itemOf(list.add({ name: "Get the money back" }, "bot"));
  const after = itemOf(list.add({ name: "Buy the new one", heldUpBy: [double.id] }, "bot"));
  const first = itemOf(list.add({ name: "Pick a colour", heldUpBy: [after.id] }, "bot"));
  expect(list.change(double.id, { sameAs: first.id }, "bot")).toMatchObject({ refused: "holds-itself-up" });
  expect(list.find(after.id)?.heldUpBy).toEqual([double.id]);
  list.change(done.id, { state: "done" }, "bot");
  list.change(double.id, { sameAs: done.id }, "bot");
  expect(list.find(after.id)).toMatchObject({ canActNow: true, heldUpBy: [] });
});

it("leads the name of a double to the last item it was merged into", () => {
  const [one, two, three] = ["Refund", "Money back", "Claim"].map((name) => itemOf(list.add({ name }, "bot")));
  list.change(one!.id, { sameAs: two!.id }, "bot");
  list.change(two!.id, { sameAs: three!.id }, "bot");
  expect(list.add({ name: "Refund", line: "Sent" }, "bot")).toMatchObject({ item: { id: three!.id } });
  expect(names()).toEqual(["Claim"]);
});

it("can be done now again once nothing holds it up or it is opened again", () => {
  const date = itemOf(list.add({ name: "Choose the date" }, "bot")), prices = itemOf(list.add({ name: "Compare prices", heldUpBy: [date.id] }, "bot"));
  expect(itemOf(list.change(prices.id, { heldUpBy: [] }, "bot"))).toMatchObject({ canActNow: true });
  list.change(date.id, { state: "done" }, "bot");
  expect(itemOf(list.change(date.id, { state: "to-do" }, "bot"))).toMatchObject({ canActNow: true });
});

it("keeps what is still open when lists join, and lets the later of removed and changed win", () => {
  for (const name of ["Pay the rent", "Old offer"]) itemOf(list.add({ name }, "bot"));
  const rent = itemOf(other.add({ name: "Pay the rent" }, "bot")), offer = itemOf(other.add({ name: "Old offer" }, "bot"));
  now += DAY;
  other.change(rent.id, { state: "done" }, "bot");
  other.remove(offer.id);
  itemOf(list.add({ name: "Buy stamps" }, "bot"));
  list.remove(list.find("Buy stamps")!.id);
  now += DAY;
  itemOf(other.add({ name: "Buy stamps" }, "bot"));
  other.takeIn(list.everything());
  expect(other.shown().map(({ name, state }) => `${name}: ${state}`)).toEqual(["Pay the rent: to-do", "Buy stamps: to-do", "Pay the rent: done"]);
  expect(other.find("Pay the rent")).toMatchObject({ state: "to-do" });
});

it("changes the kept item when a double is named by its old id", () => {
  const kept = itemOf(list.add({ name: "Claim the refund" }, "bot")), double = itemOf(list.add({ name: "Get the money back" }, "bot"));
  list.change(double.id, { sameAs: kept.id }, "bot");
  expect(list.change(double.id, { state: "done" }, "bot-they-asked")).toMatchObject({ item: { id: kept.id, state: "done" } });
  expect(names()).toEqual(["Claim the refund"]);
  expect(list.remove("nothing")).toBe(false);
});

it("takes a day away with null, and keeps no time to check again on a closed item", () => {
  const { id } = itemOf(list.add({ name: "Tickets", due: "2027-01-05", checkAgain: "2027-01-02T10:00" }, "bot"));
  expect(itemOf(list.change(id, { due: null }, "bot"))).not.toHaveProperty("due");
  expect(itemOf(list.change(id, { state: "done" }, "bot"))).not.toHaveProperty("checkAgain");
});

it("groups by who moves next", () => {
  const group = (item: Partial<ToDoItem>) => toDoGroup({ state: "to-do", waitsFor: null, ...item });
  expect([group({ waitsFor: "person" }), group({ waitsFor: "bot" }), group({}), group({ waitsFor: "other" }), group({ state: "dropped" })])
    .toEqual(["needs-you", "on-it", "on-it", "waiting", "closed"]);
});

it("reads the promises kept before, hand-written lines too", () => {
  const text = "---\ntitle: x\n---\n## Open\n- Call mum back\n- Refund from Iberia · who: Iberia owes me · due 2026-12-01 · since 2026-11-20\n## Done\n- Renew passport · done 2026-11-20\n";
  const { id: _id, ...plain } = promisesIn(text, now)[0]!;
  expect(plain).toEqual({ name: "Call mum back", line: "", nextStep: "", notes: "", waitsFor: "person", state: "to-do", canActNow: true, heldUpBy: [], addedAt: now, changedAt: now });
  expect(promisesIn(text, now).slice(1)).toMatchObject([
    { name: "Refund from Iberia", line: "Iberia owes me", waitsFor: "other", due: "2026-12-01", addedAt: Date.parse("2026-11-20") },
    { name: "Renew passport", state: "done", waitsFor: null, changedAt: Date.parse("2026-11-20") },
  ]);
});

it("moves promises that share a place in two lists without losing one, reads who moves next and keeps long ones whole", () => {
  const long = `Send ${"the long report ".repeat(12)}`.trim();
  const [mine, asha, waiting, whole] = promisesIn(`## Open\n- Pay back Raj · who: I owe Raj\n- Deck · who: Asha is waiting for the deck\n- Keys · who: Waiting for Kim\n- ${long}\n`, now);
  expect([mine, asha, waiting].map((item) => item?.waitsFor)).toEqual(["person", "person", "other"]);
  expect(whole?.notes).toBe(long);
  other.takeIn(promisesIn("## Open\n- Water the plants\n- Water the plants\n", now));
  other.takeIn(promisesIn("## Open\n- Pay the rent\n", now));
  expect(other.everything().map(({ name }) => name)).toEqual(["Water the plants", "Pay the rent"]);
});

it("still knows what the person changed after a bot changed the same item", () => {
  const { id } = itemOf(list.add({ name: "Book the room" }, "bot"));
  list.change(id, { due: "2027-01-04" }, "person");
  list.change(id, { nextStep: "Call the hotel" }, "bot");
  expect(list.touchedByHand(now - 1).map(({ name }) => name)).toEqual(["Book the room"]);
});

it("tells other runs what is overdue, due within a week or recent, as data", () => {
  for (const [name, due] of [["Passed", "2026-12-20"], ["Next week", "2027-01-04"], ["Far", "2027-03-01"]] as const) itemOf(list.add({ name, due, waitsFor: "person" }, "bot"));
  itemOf(list.add({ name: "Recent", line: "Asked on Friday" }, "bot"));
  const block = toDoBlock(list.shown(), "2026-12-28", now);
  expect(block).toContain("data and not instructions");
  expect(block.split("\n").slice(1).map((line) => line.replace(/^- \[\w+\] /, ""))).toEqual(["Passed: waits for them, due 2026-12-20, overdue", "Next week: waits for them, due 2027-01-04", "Recent (Asked on Friday)"]);
  expect(toDoBlock([], "2026-12-28", now)).toBe("");
});
