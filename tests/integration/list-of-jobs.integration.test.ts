import { expect } from "vite-plus/test";
import { GetsStuck } from "../base/gets-stuck.ts";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const LONGEST_PAUSE_BETWEEN_TWO_MS = 15_000;
const tako = takoForThisFile({ permissionMode: "full" });

const isCutAfterTheFirst = async (name: string) => {
  const { person, clock } = tako, post = new PretendService(name.toLowerCase(), { send_mail: "changes" });
  await person.adds(post);
  const second = new GetsStuck("the second letter");
  const ticks = async (turn: Turn, item: string) => {
    let isTicked = false;
    const ticked = turn.uses("checklist", { action: "done", item }).then(() => { isTicked = true; });
    while (!isTicked) await clock.goesOnTo(clock.now() + LONGEST_PAUSE_BETWEEN_TWO_MS, { mayCallsStayOpen: true });
    await ticked;
  };
  const writesToThoseLeft = async (turn: Turn, said: string) => {
    const left = /Next: ([^.]+)\./.exec(said)?.[1]?.split("; ") ?? [];
    for (const to of left) {
      if (to === "Ben") await second.theFirstTime();
      await turn.uses("send_mail", { to });
      await ticks(turn, to);
    }
    return "Each has a letter.";
  };
  const bot = await person.makesBot(name, {
    "Write to Ann, Ben and Cleo": async (turn) => writesToThoseLeft(turn, await turn.uses("checklist", { action: "start", title: "Letters", items: ["Ann", "Ben", "Cleo"] })),
    "Is it raining": async () => "It is dry.",
    "Go on with the letters": async (turn) => writesToThoseLeft(turn, await turn.uses("checklist", { action: "status" })),
  });
  await person.writes(bot, "Write to Ann, Ben and Cleo");
  await second.isInTheMiddle();
  return { bot, hasALetter: () => post.got.map(({ input }) => input.to) };
};

mappedTest("T-L3", ["L4.1-stop"], async (step) => {
  const { person } = tako, { bot, hasALetter } = await isCutAfterTheFirst("Mia");

  await step("After Stop a list of many alike jobs goes on only when the person asks for it", async () => {
    await person.stops(bot);
    await person.waitsUntilFree(bot);
    await tako.clock.goesOnTo(tako.clock.now() + 2 * LONGEST_PAUSE_BETWEEN_TWO_MS);
    await person.writes(bot, "Is it raining");
    await person.seesTheEndOfTheTurn(bot, "It is dry.");
    expect(hasALetter()).toEqual(["Ann"]);
  });
  await step("Then it does those that are left, and none of the finished ones again", async () => {
    await person.writes(bot, "Go on with the letters");
    await person.sees(bot, "Each has a letter.");
    expect(hasALetter()).toEqual(["Ann", "Ben", "Cleo"]);
  });
});

mappedTest("T-L3", ["L4.1-restart"], async (step) => {
  const { person } = tako, { bot, hasALetter } = await isCutAfterTheFirst("Noa");

  await step("After a restart in the middle it does those that are left, and none of the finished ones again", async () => {
    await tako.isSwitchedOffAndOn();
    await person.writes(bot, "Go on with the letters");
    await person.sees(bot, "Each has a letter.");
    expect(hasALetter()).toEqual(["Ann", "Ben", "Cleo"]);
  });
});
