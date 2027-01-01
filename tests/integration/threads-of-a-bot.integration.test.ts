import { expect } from "vite-plus/test";
import { HeldWork } from "../base/held-work.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });
const A_MINUTE_MS = 60_000;

mappedTest("T-C4", ["C3.1"], async (step) => {
  const { person, clock } = tako, counting = new HeldWork("counting the books");
  const mia = await person.makesBot("Mia", {
    "Look into the books": async (turn) => { await turn.uses("start_thread", { title: "Books", message: "Count the books" }); return "A thread looks."; },
    "Count the books": async () => { await counting.isHeldHere(); return "There are ninety books."; },
    "Is it raining": async () => "It is dry.",
    "There are ninety books": async () => "So we need a shelf.",
  });
  await person.writes(mia, "Look into the books");
  await person.seesTheEndOfTheTurn(mia, "A thread looks.");
  await counting.hasBegun();

  await step("While a thread works on its own, the bot answers the person", async () => {
    await person.writesMeanwhile(mia, "Is it raining?");
    await person.seesTheEndOfTheTurn(mia, "It is dry.");
  });
  await step("Its result comes back once, and the bot goes on from it", async () => {
    counting.goesOn();
    await person.seesTheEndOfTheTurn(mia, "So we need a shelf.");
    await clock.goesOnTo(clock.now() + A_MINUTE_MS);
    expect(await person.hasHeard(mia, "So we need a shelf.")).toHaveLength(1);
  });
});

mappedTest("T-C4", ["C3.2"], async (step) => {
  const { person, clock } = tako, counting = new HeldWork("counting the books");
  const ben = await person.makesBot("Ben", {
    "Look into the books": async (turn) => { await turn.uses("start_thread", { title: "Books", message: "Count the books" }); return "A thread looks."; },
    "Count the books": async () => { await counting.isHeldHere(); return "There are ninety books."; },
    "Is it raining": async () => "It is dry.",
  });
  await person.writes(ben, "Look into the books");
  await person.seesTheEndOfTheTurn(ben, "A thread looks.");
  await counting.hasBegun();
  const thread = await person.threadOf(ben, "Books");

  await step("Stop on a chat ends the thread it started, and no result of it comes later", async () => {
    await person.stops(ben);
    await person.waitsUntilFree(ben);
    counting.goesOn();
    await clock.goesOnTo(clock.now() + A_MINUTE_MS);
    await person.writes(ben, "Is it raining?");
    await person.seesTheEndOfTheTurn(ben, "It is dry.");
    for (const chat of [ben, thread]) expect((await person.chatWith(chat)).map(({ text }) => text).join()).not.toContain("ninety books");
  });
});
