import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { AiFails } from "../base/pretend-ai.ts";
import { takoForThisFile } from "../base/tako.ts";

const at = (time: string) => Date.parse(`2030-05-06T${time}:00Z`), timeZone = "UTC", MINUTE = 60_000;
const tako = takoForThisFile({ permissionMode: "auto", startsAt: at("08:57") });

mappedTest("T-F3", ["F1.4"], async (step) => {
  const { person, clock } = tako;
  const mia = await person.makesBot("Mia", {
    "Count the letters": async () => { throw new AiFails("The counting machine is broken."); },
    "Speak of the news": async () => "The news is good.",
  });
  await person.makesRoutine(mia, "letters", "Count the letters", { day: "8:58", timeZone });
  await person.makesRoutine(mia, "news", "Speak of the news", { day: "8:59", timeZone });

  await step("A run that fails is told to the person in one notification, and shows as failed", async () => {
    await clock.goesOnTo(at("09:00"));
    await person.isNotified(mia, "news: The news is good.");
    expect((await person.notificationsOf(mia)).filter(({ body }) => !body.startsWith("news"))).toEqual([expect.objectContaining({ kind: "routine-failed", body: expect.stringContaining("letters") })]);
    expect(await person.runsOf("letters")).toEqual(["failed"]);
  });
});

mappedTest("T-F3", ["F1.8"], async (step) => {
  const { person, clock } = tako;
  let asked = 0;
  const lea = await person.makesBot("Lea", {
    "Water the roses": async () => {
      asked += 1;
      throw new AiFails("The hose is broken.");
    },
  });
  await person.makesRoutineEvery(5, lea, "roses", "Water the roses");

  await step("After three failures of the same kind the routine pauses, says so in the chat, and asks the AI no more", async () => {
    const begins = clock.now();
    await clock.goesOnTo(begins + 16 * MINUTE);
    await person.isTold(lea, "Paused “roses” after 3 runs failed the same way");
    const askedUntilThen = asked;
    await clock.goesOnTo(begins + 31 * MINUTE);
    expect(asked).toBe(askedUntilThen);
    expect(await person.runsOf("roses")).toEqual(["failed", "failed", "failed"]);
  });
});
