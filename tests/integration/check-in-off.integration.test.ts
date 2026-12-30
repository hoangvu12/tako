import { expect } from "vite-plus/test";
import { tellsThem } from "../base/check-in-offers.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const at = (time: string) => Date.parse(`2030-05-06T${time}:00Z`);
const tako = takoForThisFile({ permissionMode: "full", startsAt: at("11:58") });

mappedTest("T-F8", ["F5.1"], async (step) => {
  const { person, clock } = tako;
  const basil = await person.makesBot("Basil", { "plants look dry": async () => "Give them water." });
  await person.writes(basil, "My plants look dry");
  await person.sees(basil, "Give them water.");
  const looks = async () => (await person.checkIn()).looks.map(({ outcome }) => outcome.kind);

  await step("Switched off, as it is at first, the check-in never looks and never writes", async () => {
    await person.wantsCheckIns("every two hours");
    await clock.goesOnTo(at("12:10"));
    expect(await looks()).toEqual([]);
  });
  await step("A message that waits for the quiet hours to end is taken back when the person switches it off, and no check-in follows", async () => {
    const mainBot = await person.turnsTheCheckInOn(tellsThem("Your plants are dry."));
    await person.wantsQuiet("12:30", "13:20");
    await clock.goesOnTo(at("13:10"));
    expect(await looks()).toEqual(["waits"]);
    await person.asks("PATCH", "/api/check-in", { enabled: false });
    await person.wantsCheckIns("every two hours");
    await clock.goesOnTo(at("14:10"));
    expect(await looks()).toEqual(["quiet"]);
    expect(await person.hasHeard(mainBot, "Your plants are dry.")).toEqual([]);
  });
});
