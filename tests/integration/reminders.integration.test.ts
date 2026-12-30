import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const MINUTE = 60_000, SOON_ENOUGH = 10_000;
const tako = takoForThisFile({ permissionMode: "auto" });

mappedTest("T-F7", ["F4.1"], async (step) => {
  const { person, clock } = tako;
  const start = clock.now();
  const timeIn = (minutes: number) => new Date(start + minutes * MINUTE).toISOString();
  const rita = await person.makesBot("Rita", {
    "Remind me of the plumber, the baker, the tram, the bus and the train": async (turn) => {
      for (const [name, minutes] of [["plumber", 10], ["baker", 12], ["tram", 20], ["bus", 60], ["train", 100]] as const) {
        await turn.uses("trigger", { action: "create", name, instructions: `Speak of the ${name}`, when: "schedule", schedule: { type: "once", at: timeIn(minutes) } });
      }
      return "I will.";
    },
    "Speak of the plumber": async () => "The plumber comes.",
    "Speak of the baker": async () => "The baker closes.",
    "Speak of the tram": async () => "The tram leaves.",
    "Speak of the bus": async () => "The bus leaves.",
    "Speak of the train": async () => "The train leaves.",
  });
  const paul = await person.makesBot("Paul", {
    "Come back about the laundry, the parcel, the kettle and the oven": async (turn) => {
      for (const [label, minutes] of [["laundry", 11], ["parcel", 13], ["kettle", 20], ["oven", 60]] as const) {
        await turn.uses("wait_until", { label, kind: "time", at: timeIn(minutes), follow_up: `Speak of the ${label}` });
      }
      return "I will.";
    },
    "Speak of the laundry": async () => "The laundry is dry.",
    "Speak of the parcel": async () => "The parcel is here.",
    "Speak of the kettle": async () => "The kettle boils.",
    "Speak of the oven": async () => "The oven is hot.",
  }, "program");

  await person.writes(rita, "Remind me of the plumber, the baker, the tram, the bus and the train");
  await person.writes(paul, "Come back about the laundry, the parcel, the kettle and the oven");
  await person.sees(rita, "I will.");
  await person.sees(paul, "I will.");
  await person.deletesRoutine("baker");
  await person.cancelsWait("parcel");

  await step("A reminder comes once, at its time", async () => {
    for (const [bot, text, minutes] of [[rita, "The plumber comes.", 10], [paul, "The laundry is dry.", 11]] as const) {
      const due = start + minutes * MINUTE;
      await clock.goesOnTo(due);
      const { at } = await person.sees(bot, text);
      expect(at).toBeGreaterThanOrEqual(due);
      expect(at).toBeLessThan(due + SOON_ENOUGH);
    }
    await clock.goesOnTo(start + 20 * MINUTE);
    await person.sees(rita, "The tram leaves.");
    await person.sees(paul, "The kettle boils.");
    expect(await person.hasHeard(rita, "The plumber comes.")).toHaveLength(1);
    expect(await person.hasHeard(paul, "The laundry is dry.")).toHaveLength(1);
  });
  await step("A cancelled one never comes", async () => {
    expect(await person.hasHeard(rita, "The baker closes.")).toHaveLength(0);
    expect(await person.hasHeard(paul, "The parcel is here.")).toHaveLength(0);
  });
  await step("One due while Tako was off comes once, after the start", async () => {
    await tako.isOffUntil(start + 90 * MINUTE);
    await person.sees(rita, "The bus leaves.");
    await person.sees(paul, "The oven is hot.");
    await clock.goesOnTo(start + 100 * MINUTE);
    await person.sees(rita, "The train leaves.");
    expect(await person.hasHeard(rita, "The bus leaves.")).toHaveLength(1);
    expect(await person.hasHeard(paul, "The oven is hot.")).toHaveLength(1);
  });
});
