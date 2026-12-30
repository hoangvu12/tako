import { expect } from "vite-plus/test";
import { tellsThem } from "../base/check-in-offers.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const at = (time: string) => Date.parse(`2030-05-06T${time}:00Z`);
const NOTHING_LEFT_TO_LOOK_AT = "";
const tako = takoForThisFile({ permissionMode: "full", startsAt: at("11:58") });

mappedTest("T-F8", ["F5.2-quiet-hours"], async (step) => {
  const { person, clock } = tako;
  const mainBot = await person.turnsTheCheckInOn(tellsThem("Your plants are dry.", NOTHING_LEFT_TO_LOOK_AT), "program");
  await person.wantsCheckIns("every two hours");
  await person.wantsQuiet("11:30", "12:20");
  const basil = await person.makesBot("Basil", { "plants look dry": async () => "Give them water." });
  await person.writes(basil, "My plants look dry");
  await person.sees(basil, "Give them water.");
  const comes = async () => (await person.hasHeard(mainBot, "Your plants are dry.")).length;

  await step("What it writes in the quiet hours does not come while they last, also over a restart", async () => {
    await clock.goesOnTo(at("12:10"));
    expect((await person.checkIn()).looks[0]!.outcome.kind).toBe("waits");
    await tako.isSwitchedOffAndOn();
    await clock.goesOnTo(at("12:18"));
    expect(await comes()).toBe(0);
  });
  await step("It comes once when they end", async () => {
    await clock.goesOnTo(at("12:22"));
    expect(await comes()).toBe(1);
  });
  await step("At the next time nothing is new: no AI is asked, and nothing is spent", async () => {
    const { weekUsd } = await person.checkIn();
    expect(weekUsd).toBeGreaterThan(0);
    await person.wantsCheckIns("three a day");
    await clock.goesOnTo(at("13:10"));
    const next = await person.checkIn();
    expect(next.looks.map(({ outcome }) => outcome.kind)).toEqual(["skipped", "told"]);
    expect(next.weekUsd).toBe(weekUsd);
    expect(await comes()).toBe(1);
  });
});
