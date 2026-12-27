import { afterEach, expect, it, vi } from "vite-plus/test";

import { approvedSince, factsIn, forgetExact, heldFacts, insertFact, keepQuarantined, personForgets, personRevises, putBack, removeFacts, userScope, type NewFact, type Scope } from "../memory-library.ts";
import { devicesWithHome, SHOWS } from "../testing/devices-with-home.ts";
import { sharedFactsDoc } from "./shared-facts.ts";

const DAY = 86_400_000;
const day = (count: number) => Date.UTC(2026, 0, 1) + count * DAY;
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

let run = 0;
function factsOf(scope: Scope, soon: () => void) {
  const disk = { damaged: false };
  const then = <T>(result: T) => { soon(); return result; };
  const named = (text: string) => factsIn([scope], ["live", "history", "quarantine"]).find((fact) => fact.text === text)!.id;
  return {
    docs: [sharedFactsDoc({ scope, databaseWasDamaged: () => disk.damaged })],
    learn: (text: string, learnedAt: number, more: Partial<NewFact> = {}) => then(insertFact(scope, { type: "user_profile", meta: {}, text, writer: { id: "scout", name: "Scout" }, learnedAt, ...more })),
    change: (from: string, to: string) => then(personRevises([scope], named(from), to)),
    forget: (text: string) => then(personForgets([scope], [named(text)])[0]!),
    botForgets: (text: string) => then(forgetExact(scope, "user_profile", {}, text, null)),
    undo: (gone: Parameters<typeof putBack>[0]) => then(putBack(gone)),
    keep: (text: string) => then(keepQuarantined([scope], named(text))),
    loseToDamage(text: string) {
      removeFacts([named(text)]);
      disk.damaged = true;
      soon();
    },
    known: () => factsIn([scope]).map((fact) => [fact.text, fact.learnedAt] as const).sort(([a, day], [b, other]) => a.localeCompare(b) || day - other),
    waiting: () => heldFacts([scope]).map(({ fact }) => [fact.text, fact.learnedAt]),
    approved: () => approvedSince([scope], 0).map(({ fact }) => fact.text),
  };
}
type Facts = ReturnType<typeof factsOf>;

async function desktopAndLaptop(before: (desk: Facts, book: Facts) => void) {
  run += 1;
  const made: Facts[] = [];
  const { devices, close } = await devicesWithHome(["desktop", "laptop"], (_, name, soon) => {
    made.push(factsOf(userScope(`${name}-${run}`), soon));
    if (made.length === 2) before(made[0]!, made[1]!);
    return made.at(-1)!;
  });
  closers.push(close);
  const [desk, book] = devices as [typeof devices[0], typeof devices[0]];
  const bothKnow = (facts: Record<string, number | number[]>) => {
    const lines = Object.entries(facts).flatMap(([text, days]) => [days].flat().map((learnedAt) => [text, learnedAt] as const)).sort(([a, one], [b, other]) => a.localeCompare(b) || one - other);
    return vi.waitFor(() => { expect([desk.known(), book.known()]).toEqual([lines, lines]); }, SHOWS);
  };
  const homeAway = async (away: boolean) => {
    desk.device.away(away);
    await vi.waitFor(() => { expect(book.device.link.devices().find((one) => !one.self)?.online).toBe(!away); }, SHOWS);
  };
  return { desk, book, bothKnow, homeAway };
}

it("the first time, both computers have every fact with its day, and a sentence saved on both once with its earlier day", async () => {
  const { desk, book, bothKnow } = await desktopAndLaptop((home, laptop) => {
    home.learn("Lives in Lisbon.", day(1));
    home.learn("Drinks tea.", day(9));
    home.learn("Has a dog.", day(4), { state: "quarantine", source: "web" });
    laptop.learn("Works Monday to Thursday.", day(2));
    laptop.learn("Drinks tea.", day(3), { state: "quarantine", source: "web" });
    laptop.learn("Has a dog.", day(5));
    home.learn("Has a cat.", day(9), { state: "quarantine", source: "web" });
    laptop.learn("Has a cat.", day(3), { state: "quarantine", source: "web" });
    laptop.learn("Has a boat.", day(6), { state: "quarantine", source: "web" });
  });
  await bothKnow({ "Lives in Lisbon.": day(1), "Drinks tea.": day(3), "Works Monday to Thursday.": day(2), "Has a dog.": day(4) });
  for (const one of [desk, book]) expect(one.waiting()).toEqual([["Has a boat.", day(6)], ["Has a cat.", day(3)]]);
  book.keep("Has a boat.");
  await vi.waitFor(() => { for (const one of [desk, book]) expect([one.waiting(), one.approved()]).toEqual([[["Has a cat.", day(3)]], ["Has a boat."]]); }, SHOWS);
}, 60_000);

it("facts whose words differ only in case or a full stop are all kept, and forgetting one forgets that one", async () => {
  const { book, bothKnow } = await desktopAndLaptop((home, laptop) => {
    home.learn("Uses 1 Mg", day(1));
    laptop.learn("Uses 1 mg", day(2));
    laptop.learn("Drinks tea.", day(3));
    home.learn("Drinks tea", day(4));
  });
  await bothKnow({ "Uses 1 Mg": day(1), "Uses 1 mg": day(2), "Drinks tea.": day(3), "Drinks tea": day(4) });
  book.botForgets("Uses 1 mg");
  book.botForgets("Drinks tea");
  await bothKnow({ "Uses 1 Mg": day(1), "Drinks tea.": day(3) });
}, 60_000);

it("a sentence that is there twice stays there twice on both, and forgetting one of them, or taking that back, is about that one", async () => {
  const { desk, book, bothKnow } = await desktopAndLaptop((home, laptop) => {
    home.learn("Plays the cello.", day(1));
    home.learn("Plays the viola.", day(5));
    home.change("Plays the viola.", "Plays the cello.");
    laptop.learn("Plays the cello.", day(3));
  });
  await bothKnow({ "Plays the cello.": [day(1), day(5)] });
  const first = book.forget("Plays the cello.");
  expect(first.learnedAt).toBe(day(1));
  await bothKnow({ "Plays the cello.": day(5) });
  book.undo(first);
  await bothKnow({ "Plays the cello.": [day(1), day(5)] });
  desk.learn("Drinks tea.", day(6));
  await bothKnow({ "Plays the cello.": [day(1), day(5)], "Drinks tea.": day(6) });
}, 60_000);

it("a sentence both computers knew keeps the earlier of its two days", async () => {
  const { bothKnow } = await desktopAndLaptop((home, laptop) => {
    home.learn("Drinks tea.", day(9));
    laptop.learn("Drinks tea.", day(3));
  });
  await bothKnow({ "Drinks tea.": day(3) });
}, 60_000);

it("what is added, changed and forgotten on either computer while Home is offline is the same on both afterwards, and a changed fact keeps its day", async () => {
  const { desk, book, bothKnow, homeAway } = await desktopAndLaptop((home) => {
    for (const [index, text] of ["Plays the cello.", "Drinks tea.", "Keeps bees.", "Rides a bike."].entries()) home.learn(text, day(index));
  });
  await bothKnow({ "Plays the cello.": day(0), "Drinks tea.": day(1), "Keeps bees.": day(2), "Rides a bike.": day(3) });
  await homeAway(true);
  book.change("Plays the cello.", "Plays the viola.");
  book.forget("Drinks tea.");
  book.learn("Has a sister in Braga.", day(7));
  desk.change("Keeps bees.", "Keeps chickens.");
  desk.forget("Rides a bike.");
  desk.learn("Has a brother in Faro.", day(8));
  await homeAway(false);
  await bothKnow({ "Plays the viola.": day(0), "Keeps chickens.": day(2), "Has a sister in Braga.": day(7), "Has a brother in Faro.": day(8) });
}, 90_000);

it.each(["desktop", "laptop"])("a fact lost to a damaged database on the %s comes back from the other computer", async (damaged) => {
  const { desk, book, bothKnow } = await desktopAndLaptop((home) => {
    home.learn("Lives in Lisbon.", day(1));
    home.learn("Drinks tea.", day(2));
  });
  const all = { "Lives in Lisbon.": day(1), "Drinks tea.": day(2) };
  await bothKnow(all);
  const one = damaged === "desktop" ? desk : book;
  one.loseToDamage("Drinks tea.");
  expect(one.known()).toEqual([["Lives in Lisbon.", day(1)]]);
  await bothKnow(all);
  book.forget("Lives in Lisbon.");
  await bothKnow({ "Drinks tea.": day(2) });
}, 60_000);
