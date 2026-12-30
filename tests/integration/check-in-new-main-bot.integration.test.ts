import { expect } from "vite-plus/test";
import { tellsThem } from "../base/check-in-offers.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const at = (time: string) => Date.parse(`2030-05-06T${time}:00Z`);
const tako = takoForThisFile({ permissionMode: "full", startsAt: at("11:58") });

mappedTest("T-F8", ["D5.1"], async (step) => {
  const { person, clock } = tako;
  const oldMainBot = await person.turnsTheCheckInOn({ ...tellsThem("Your plants are dry."), "Thanks": async () => "Any time." });
  await person.wantsCheckIns("every two hours");
  const basil = await person.makesBot("Basil", { "look dry": async () => "Give them water." });
  const nova = await person.makesBot("Nova", tellsThem("Your herbs are dry."));
  await person.writes(basil, "My plants look dry");
  await clock.goesOnTo(at("12:10"));
  await person.sees(oldMainBot, "Your plants are dry.");
  await person.writes(oldMainBot, "Thanks");
  await person.sees(oldMainBot, "Any time.");

  await step("After the main bot is replaced, only the new one writes first", async () => {
    await person.asks("PUT", "/api/main-bot", { botId: nova.id });
    await person.writes(basil, "My herbs look dry");
    await person.wantsCheckIns("three a day");
    await clock.goesOnTo(at("13:10"));
    await person.sees(nova, "Your herbs are dry.");
    expect(await person.hasHeard(oldMainBot, "Your plants are dry.")).toHaveLength(1);
  });
});
