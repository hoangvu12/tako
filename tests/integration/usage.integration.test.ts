import { expect } from "vite-plus/test";
import { GetsStuck } from "../base/gets-stuck.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { LimitReached } from "../base/pretend-ai.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });
const AN_HOUR_MS = 3_600_000, USD_FOR_A_REPLY = 1, REPLIES_WITH_A_PRICE = 2;

mappedTest("T-J8", ["J6.1"], async (step) => {
  const { person } = tako, letter = new GetsStuck("the letter");
  const mia = await person.makesBot("Mia", {
    "Count the boats": async () => "Four boats.",
    "Count the sails": async () => "Seven sails.",
    "Write the letter": async () => { await letter.theFirstTime(); return "Never said."; },
    "Count the stars": async () => { throw new LimitReached(tako.clock.now() + AN_HOUR_MS); },
  }, "program");
  const rex = await person.makesBot("Rex", { "Count the geese": async () => "Two geese." });
  const numbers = async () => ({ ofThePerson: await person.whatWasUsed("user", "The person"), ofRex: await person.whatWasUsed("bot", "Rex") });

  const before = await step("Each reply is counted once with its tokens and its price, and one that was stopped or failed adds no money", async () => {
    await person.writes(mia, "Count the boats");
    await person.sees(mia, "Four boats.");
    await person.writes(mia, "Write the letter");
    await letter.isInTheMiddle();
    await person.stops(mia);
    await person.writes(mia, "Count the sails");
    await person.sees(mia, "Seven sails.");
    await person.writes(mia, "Count the stars");
    await person.waitsUntilFree(mia);
    await person.writes(rex, "Count the geese");
    await person.sees(rex, "Two geese.");
    await person.waitsUntilFree(rex);
    await person.findsOut("what the person's messages used", async () => {
      expect(await person.whatWasUsed("user", "The person")).toMatchObject({ turns: 5, input: 10 * REPLIES_WITH_A_PRICE, output: 5 * REPLIES_WITH_A_PRICE, costUsd: USD_FOR_A_REPLY * REPLIES_WITH_A_PRICE });
    });
    return await numbers();
  });
  await step("A price that nobody knows is shown as unknown and not as free", async () => {
    expect(before.ofRex).toMatchObject({ costUsd: null, unpriced: before.ofRex!.turns });
  });
  await step("After a restart the numbers are the same", async () => {
    await tako.isSwitchedOffAndOn();
    expect(await numbers()).toEqual(before);
  });
});
