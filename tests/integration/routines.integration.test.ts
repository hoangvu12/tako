import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const SOON_ENOUGH = 10_000, timeZone = "Europe/Berlin";
const LAST_WINTER_DAY = "2030-03-30T", FIRST_SUMMER_DAY = "2030-03-31T", WINTER = "+01:00", SUMMER = "+02:00";
const tako = takoForThisFile({ permissionMode: "auto", startsAt: Date.parse(`${LAST_WINTER_DAY}08:57${WINTER}`) });

mappedTest("T-F1", ["F1.1", "F1.5"], async (step) => {
  const { person, clock } = tako;
  const mia = await person.makesBot("Mia", {
    "Speak of the plants": async () => "The plants are dry.",
    "Speak of the bins": async () => "The bins are full.",
    "Speak of the news": async () => "The news is good.",
  });
  await person.makesRoutine(mia, "plants", "Speak of the plants", { day: "8:58", timeZone });
  await person.makesRoutine(mia, "bins", "Speak of the bins", { day: "8:59", timeZone });
  await person.makesRoutine(mia, "news", "Speak of the news", { day: "9:00", timeZone });

  await step("A routine runs once, at its time, and its answer stands in the chat", async () => {
    for (const [time, text] of [["08:58", "The plants are dry."], ["08:59", "The bins are full."], ["09:00", "The news is good."]] as const) {
      const due = Date.parse(LAST_WINTER_DAY + time + WINTER);
      await clock.goesOnTo(due);
      const { at } = await person.sees(mia, text);
      expect(at).toBeGreaterThanOrEqual(due);
      expect(at).toBeLessThan(due + SOON_ENOUGH);
    }
    expect(await person.hasHeard(mia, "The plants are dry.")).toHaveLength(1);
    expect(await person.hasHeard(mia, "The bins are full.")).toHaveLength(1);
  });
  await person.pausesRoutine("plants");
  await person.deletesRoutine("bins");
  await tako.isOffUntil(Date.parse(`${FIRST_SUMMER_DAY}08:57${SUMMER}`));
  await step("After a night with Tako off, 9 o'clock stays 9 o'clock over the clock change", async () => {
    const due = Date.parse(`${FIRST_SUMMER_DAY}09:00${SUMMER}`);
    await clock.goesOnTo(due);
    const { at } = await person.sees(mia, "The news is good.", 2);
    expect(at).toBeGreaterThanOrEqual(due);
    expect(at).toBeLessThan(due + SOON_ENOUGH);
  });
  await step("Paused or deleted, it never runs again", async () => {
    expect(await person.hasHeard(mia, "The plants are dry.")).toHaveLength(1);
    expect(await person.hasHeard(mia, "The bins are full.")).toHaveLength(1);
  });
});
