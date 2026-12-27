import { afterEach, expect, it, vi } from "vite-plus/test";

import { dayCards, forgetFacts, matching, memoriesOf, type LibraryFactView } from "./memory-library";

afterEach(() => { vi.unstubAllGlobals(); });

const NOW = new Date(2026, 11, 26, 18, 32).getTime();
const at = (daysBack: number, hour = 9) => new Date(2026, 11, 26 - daysBack, hour).getTime();
let next = 0;
const fact = (text: string, learnedAt: number, over: Partial<LibraryFactView> = {}): LibraryFactView => ({
  id: `f${++next}`, path: "/bot/behavior", type: "behavior", kind: null, name: null, text, learnedAt, writerName: null, state: "live", ...over,
});
const words = (facts: readonly LibraryFactView[]) => facts.map((one) => one.text);

it("lists a bot's own memories newest first, whatever their kind, and keeps the shared ones apart", () => {
  const view = {
    facts: [
      fact("Old journal day", at(40), { type: "journal", path: "/bot/journal" }),
      fact("Ana Reyes is allergic to peanuts.", at(1), { type: "world", kind: "person", name: "Ana Reyes" }),
      fact("Ask before sending anything to a customer.", at(0)),
      fact("Was true once", at(0), { state: "history" }),
      fact("Waits for a yes", at(0), { state: "quarantine" }),
    ],
    shared: [fact("Lives in Lisbon.", at(60), { type: "user_profile", path: "/user/profile" })],
  };
  expect(words(memoriesOf(view, "own"))).toEqual(["Ask before sending anything to a customer.", "Ana Reyes is allergic to peanuts.", "Old journal day"]);
  expect(words(memoriesOf(view, "shared"))).toEqual(["Lives in Lisbon."]);
});

it("puts today, yesterday and everything earlier in a card each, and leaves out a day with nothing", () => {
  const facts = [fact("this morning", at(0, 1)), fact("late yesterday", at(1, 23)), fact("on Tuesday", at(4)), fact("last year", at(400))];
  expect(dayCards(facts, NOW).map(words)).toEqual([["this morning"], ["late yesterday"], ["on Tuesday", "last year"]]);
  expect(dayCards([facts[0]!, facts[3]!], NOW).map(words)).toEqual([["this morning"], ["last year"]]);
});

it("finds the memories that hold every word typed, in the text or the name they are filed under, without minding case or accents", () => {
  const facts = [
    fact("Spring tasting: the train to Porto leaves Friday at 9:10.", at(0)),
    fact("Is allergic to peanuts.", at(1), { type: "world", kind: "person", name: "Ana Reyés" }),
    fact("Talked about the Porto trip and picked the Friday train.", at(50)),
  ];
  expect(words(matching(facts, "TRAIN friday"))).toEqual([facts[0]!.text, facts[2]!.text]);
  expect(words(matching(facts, "train spring"))).toEqual([facts[0]!.text]);
  expect(words(matching(facts, "reyes"))).toEqual(["Is allergic to peanuts."]);
  expect(matching(facts, "zebra")).toEqual([]);
  expect(matching(facts, "  ")).toEqual(facts);
});

it("forgets more than ten thousand memories by sending them in parts of at most ten thousand that name each one once", async () => {
  const asked: string[][] = [];
  vi.stubGlobal("fetch", vi.fn(async (_input: unknown, init?: RequestInit) => {
    const { ids } = JSON.parse(String(init!.body)) as { ids: string[] };
    asked.push(ids);
    return new Response(JSON.stringify({ forgotten: ids.length }), { status: 200, headers: { "content-type": "application/json" } });
  }));
  const ids = Array.from({ length: 25_001 }, (_, n) => `m${n}`);

  await forgetFacts("scout", ids);

  expect(asked.map((part) => part.length)).toEqual([10_000, 10_000, 5_001]);
  expect(asked.flat()).toEqual(ids);
});
