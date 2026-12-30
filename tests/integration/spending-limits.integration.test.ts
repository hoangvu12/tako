import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const timeZone = "UTC", ENDS_WITH_THE_CHAT_SINCE_THE_LAST_RUN = "</chat-since-last-run>";
const at = (day: number, time: string) => Date.parse(`2030-05-0${day}T${time}Z`);
const tako = takoForThisFile({ permissionMode: "auto", startsAt: at(1, "07:59") });

for (const [kind, day, before, due, after] of [["bot", 1, "07:59", "08:00", "08:01"], ["routine", 2, "08:01", "08:02", "08:03"]] as const) {
  mappedTest("T-J9", ["J7.1"], async (step) => {
    const { person, clock } = tako;
    const kim = await person.makesBot("Kim", {
      "Speak of the plants": async () => "The plants are dry.",
      "Are you there": async () => "Yes, here.",
      [ENDS_WITH_THE_CHAT_SINCE_THE_LAST_RUN]: async () => "The plants are still dry.",
    }, "program");
    const mia = await person.makesBot("Mia", { "Speak of the news": async () => "The news is good." });
    const plants = `plants of the ${kind}`, news = `news beside the ${kind}`;
    await person.makesRoutine(kim, plants, "Speak of the plants", { day: due, timeZone });
    await person.makesRoutine(mia, news, "Speak of the news", { day: after, timeZone });
    await person.capsTheWeekOf(kind, kind === "bot" ? kim.id : await person.idOfRoutine(plants), 1);
    const timesSaid = async () => (await person.chatWith(kim)).filter(({ tool }) => tool?.name.includes("reached its weekly cap")).length;

    await step("A cap is reached: the chat says so, and the person still gets an answer", async () => {
      await clock.goesOnTo(at(day, due));
      await person.sees(kim, "The plants are dry.");
      await person.isTold(kim, "reached its weekly cap");
      await person.writes(kim, "Are you there");
      await person.seesTheEndOfTheTurn(kim, "Yes, here.");
    });

    await step("After a restart the routine still doesn't start by itself, and nothing is said a second time", async () => {
      await tako.isOffUntil(at(day + 1, before));
      await clock.goesOnTo(at(day + 1, after));
      await person.sees(mia, "The news is good.");
      expect(await person.hasHeard(kim, "The plants are still dry.")).toEqual([]);
      expect(await timesSaid()).toBe(1);
    });

    await step("Started by hand, it runs", async () => {
      await person.startsRoutine(plants);
      await person.sees(kim, "The plants are still dry.");
    });
  }, `of a ${kind}`);
}
