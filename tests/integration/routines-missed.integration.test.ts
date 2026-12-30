import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const timeZone = "UTC", DAY = "2030-05-06T";
const at = (time: string) => Date.parse(`${DAY}${time}Z`);
const tako = takoForThisFile({ permissionMode: "auto", startsAt: at("07:00") });

mappedTest("T-F2", ["F1.2"], async (step) => {
  const { person, clock } = tako;
  const mia = await person.makesBot("Mia", {
    "Speak of the plants": async () => "The plants are dry.",
    "Speak of the bins": async () => "The bins are full.",
    "Speak of the news": async () => "The news is good.",
  });
  await person.makesRoutine(mia, "plants", "Speak of the plants", { day: "8:00", timeZone });
  await person.makesRoutine(mia, "bins", "Speak of the bins", { day: "20:00", timeZone });
  await person.makesRoutine(mia, "news", "Speak of the news", { day: "21:01", timeZone });
  await tako.isOffUntil(at("21:00"));

  await step("An hour late it runs once", async () => {
    await person.sees(mia, "The bins are full.");
    await clock.goesOnTo(at("21:01"));
    await person.sees(mia, "The news is good.");
    expect(await person.hasHeard(mia, "The bins are full.")).toHaveLength(1);
  });
  await step("Thirteen hours late it does not run and is shown as missed", async () => {
    expect(await person.hasHeard(mia, "The plants are dry.")).toHaveLength(0);
    expect(await person.runsOf("plants")).toEqual(["missed"]);
  });
});
