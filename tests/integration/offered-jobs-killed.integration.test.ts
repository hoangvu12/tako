import { expect } from "vite-plus/test";
import { BEFORE_A_CHECK_IN, CHECK_IN_IS_OVER, offersToWater, waters } from "../base/check-in-offers.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const wet = (plant: string) => ({ tool: "water_bed", input: { plant } });
const tako = takoForThisFile({ permissionMode: "full", startsAt: BEFORE_A_CHECK_IN });

mappedTest("T-G5", ["F6.1-killed"], async (step) => {
  const { person, clock } = tako;
  const garden = new PretendService("garden", { water_bed: "changes" });
  await person.adds(garden);
  const mainBot = await person.turnsTheCheckInOn({ ...offersToWater("ferns"), ...waters("Water the beans", "beans") });
  const basil = await person.makesBot("Basil", { "plants look dry": async () => "Give them water." });
  await person.writes(basil, "My plants look dry");
  await person.sees(basil, "Give them water.");
  await clock.goesOnTo(CHECK_IN_IS_OVER);

  await step("Pressed while the bot is at work, and killed before the job began: the card opens again, and Start runs it", async () => {
    garden.holdsItsNextAnswer();
    await person.writes(mainBot, "Water the beans");
    await garden.getsOne();
    await person.startsTheJob(mainBot, await person.isOfferedAJob(mainBot));
    await tako.isKilledAndStartsAgain();
    await person.startsTheJob(mainBot, await person.isOfferedAJob(mainBot));
    await person.sees(mainBot, "The ferns got water.");
    expect(garden.got).toEqual([wet("beans"), wet("ferns")]);
  });
});
