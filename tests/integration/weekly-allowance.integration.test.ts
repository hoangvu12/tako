import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const timeZone = "UTC", SUNDAY = "2030-05-05T", MONDAY = "2030-05-06T";
const at = (day: string, time: string) => Date.parse(`${day}${time}Z`);
const tako = takoForThisFile({ permissionMode: "auto", startsAt: at(SUNDAY, "23:49") });

mappedTest("T-J9", ["J7.2"], async (step) => {
  const { person, clock } = tako;
  const kim = await person.makesBot("Kim", { "Think hard": async () => "I thought hard." }, "program");
  const mia = await person.makesBot("Mia", {
    "Are you there": async () => "Yes, here.",
    "Speak of the plants": async () => "The plants are dry.",
    "Speak of the bins": async () => "The bins are full.",
    "Speak of the post": async () => "The post is in.",
    "Speak of the news": async () => "The news is good.",
  });
  for (const [name, day] of [["plants", "23:50"], ["bins", "23:51"], ["post", "23:52"], ["news", "0:01"]] as const) await person.makesRoutine(mia, name, `Speak of the ${name}`, { day, timeZone });
  const asksMia = () => person.writes(mia, "Are you there");

  await step("The weekly allowance is used up: the person's new message is refused with the reason", async () => {
    await person.setsTheWeeklyAllowance(1);
    await person.writes(kim, "Think hard");
    await person.hasUsedUpTheWeek();
    await expect(asksMia()).rejects.toThrow("Weekly limit reached, so new tasks wait until Monday");
  });

  await step("After a top-up the person and the routines go again, and the routine that was due meanwhile did not run", async () => {
    await clock.goesOnTo(at(SUNDAY, "23:50"));
    await person.seesTheRoutineMissed("plants");
    await person.topsUpTheWeek(1);
    await asksMia();
    await person.sees(mia, "Yes, here.");
    await clock.goesOnTo(at(SUNDAY, "23:51"));
    await person.sees(mia, "The bins are full.");
    expect(await person.hasHeard(mia, "The plants are dry.")).toEqual([]);
  });

  await step("Used up again, Saver mode opens the person's own chats and no routine", async () => {
    await person.writes(kim, "Think hard");
    await person.hasUsedUpTheWeek();
    await expect(asksMia()).rejects.toThrow("Weekly limit reached");
    await person.turnsSaverModeOn();
    await clock.goesOnTo(at(SUNDAY, "23:52"));
    await person.seesTheRoutineMissed("post");
    await asksMia();
    await person.sees(mia, "Yes, here.", 2);
  });

  await step("On Monday the routines go again", async () => {
    await clock.goesOnTo(at(MONDAY, "00:01"));
    await person.sees(mia, "The news is good.");
    expect(await person.hasHeard(mia, "The post is in.")).toEqual([]);
  });
});
