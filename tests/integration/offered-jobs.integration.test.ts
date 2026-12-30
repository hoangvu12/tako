import { expect } from "vite-plus/test";
import { BEFORE_A_CHECK_IN, CHECK_IN_IS_OVER, offersToWater } from "../base/check-in-offers.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const wet = (plant: string) => ({ tool: "water_bed", input: { plant } });
const tako = takoForThisFile({ permissionMode: "full", startsAt: BEFORE_A_CHECK_IN });

mappedTest("T-G5", ["F6.1-pressed-twice"], async (step) => {
  const { person, clock } = tako;
  const garden = new PretendService("garden", { water_bed: "changes" });
  await person.adds(garden);
  const mainBot = await person.turnsTheCheckInOn(offersToWater("roses", "herbs"));
  const basil = await person.makesBot("Basil", { "plants look dry": async () => "Give them water." });
  await person.writes(basil, "My plants look dry");
  await person.sees(basil, "Give them water.");
  await clock.goesOnTo(CHECK_IN_IS_OVER);

  await step("Start pressed on two devices at the same moment, the offered job runs once", async () => {
    const offer = await person.isOfferedAJob(mainBot);
    const otherDevice = await tako.personOnAnotherDevice();
    await Promise.allSettled([person.startsTheJob(mainBot, offer), otherDevice.startsTheJob(mainBot, offer)]);
    await person.startsTheJob(mainBot, await person.isOfferedAJob(mainBot));
    await person.sees(mainBot, "The herbs got water.");
    expect(garden.got).toEqual([wet("roses"), wet("herbs")]);
  });
});
