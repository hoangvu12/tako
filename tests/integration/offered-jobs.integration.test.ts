import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const BEFORE_A_CHECK_IN = Date.parse("2030-05-06T07:58:00Z"), CHECK_IN_IS_OVER = Date.parse("2030-05-06T08:10:00Z");
const wet = (plant: string) => ({ tool: "water_bed", input: { plant } });
const waters = (asked: string, plant: string) => ({
  [asked]: async (turn: Turn) => {
    await turn.uses("water_bed", { plant });
    return `The ${plant} got water.`;
  },
});
const tako = takoForThisFile({ permissionMode: "full", startsAt: BEFORE_A_CHECK_IN });

mappedTest("T-G5", ["F6.1"], async (step) => {
  const { person, clock } = tako;
  const garden = new PretendService("garden", { water_bed: "changes" });
  await person.adds(garden);
  const mainBot = await person.turnsTheCheckInOn({
    "the helper's part": async (turn) => {
      await turn.uses("check_in_hand_in", {
        asked: ["Is there something to do?"], found: ["The roses are dry"],
        note: { found: "The roses are dry", checked: "The garden", goOn: "Look at the roses again" }, report: "The roses are dry.",
      });
      return "The report is handed in.";
    },
    "a report from your check-in": async (turn) => {
      await turn.uses("check_in_message", {
        text: "Your roses are dry.", about: "the dry roses",
        offers: ["roses", "herbs", "ferns"].map((plant) => ({ title: `Water the ${plant}`, reason: "They are dry.", instructions: `Give the ${plant} water.` })),
      });
      return "I told them.";
    },
    ...waters("Give the roses water", "roses"), ...waters("Give the herbs water", "herbs"), ...waters("Give the ferns water", "ferns"), ...waters("Water the beans", "beans"),
  });
  const basil = await person.makesBot("Basil", { "roses look dry": async () => "Give them water." });
  await person.writes(basil, "My roses look dry");
  await person.sees(basil, "Give them water.");

  await step("Start pressed on two devices at the same moment, the offered job runs once", async () => {
    await clock.goesOnTo(CHECK_IN_IS_OVER);
    const offer = await person.isOfferedAJob(mainBot);
    const otherDevice = await tako.personOnAnotherDevice();
    await Promise.allSettled([person.startsTheJob(mainBot, offer), otherDevice.startsTheJob(mainBot, offer)]);
    await person.startsTheJob(mainBot, await person.isOfferedAJob(mainBot));
    await person.sees(mainBot, "The herbs got water.");
    expect(garden.got).toEqual([wet("roses"), wet("herbs")]);
  });

  await step("Pressed while the bot is at work, and killed before the job began: the card opens again, and Start runs it", async () => {
    garden.holdsItsNextAnswer();
    await person.writes(mainBot, "Water the beans");
    await garden.getsOne();
    await person.startsTheJob(mainBot, await person.isOfferedAJob(mainBot));
    await tako.isKilledAndStartsAgain();
    await person.startsTheJob(mainBot, await person.isOfferedAJob(mainBot));
    await person.sees(mainBot, "The ferns got water.");
    expect(garden.got).toEqual([wet("roses"), wet("herbs"), wet("beans"), wet("ferns")]);
  });
});
