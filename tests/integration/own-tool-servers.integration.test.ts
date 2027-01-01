import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Answers } from "../base/pretend-ai.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });
const watersThe = (plant: string): Answers[string] => async (turn) => (await turn.uses("water_bed", { plant }).catch(String)) === "Done." ? `The ${plant} got water.` : `I can't water the ${plant}.`;

mappedTest("T-H4", ["H4.1"], async (step) => {
  const { person } = tako, garden = new PretendService("garden", { water_bed: "changes" }, "asks for a sign-in");
  const answers = { "Water the roses": watersThe("roses"), "Water the tulips": watersThe("tulips") };
  const mia = await person.makesBot("Mia", answers), kim = await person.makesBot("Kim", answers);
  const roses = { tool: "water_bed", input: { plant: "roses" } }, tulips = { tool: "water_bed", input: { plant: "tulips" } };
  await person.adds(garden);

  await step("A bot uses a tool server once the person has signed in to it, and not before", async () => {
    await person.writes(mia, "Water the roses");
    await person.seesTheEndOfTheTurn(mia, "I can't water the roses.");
    await person.signsInToTheToolServer(garden);
    await person.writes(mia, "Water the tulips");
    await person.seesTheEndOfTheTurn(mia, "The tulips got water.");
    expect(garden.got).toEqual([tulips]);
  });
  await step("Switched off for one bot, its tools are gone for that bot alone", async () => {
    await person.takesItsToolServersAway(mia);
    await person.writes(mia, "Water the roses");
    await person.sees(mia, "I can't water the roses.", 2);
    await person.writes(kim, "Water the roses");
    await person.sees(kim, "The roses got water.");
    expect(garden.got).toEqual([tulips, roses]);
  });
});

mappedTest("T-H4", ["H4.2"], async (step) => {
  const { person } = tako, garden = new PretendService("pond", { water_bed: "changes" }), stuck = new PretendService("stuck", { wait: "reads" });
  await person.adds(garden);
  await person.adds(stuck);
  await person.addsABrokenToolServer("broken");
  const mia = await person.makesBot("Mia", { "Water the roses": watersThe("roses"), "Water the tulips": watersThe("tulips") });

  await step("A tool server that is broken stops no bot from answering and from using another one", async () => {
    await person.writes(mia, "Water the roses");
    await person.sees(mia, "The roses got water.");
  });
  await step("Nor does one that worked and now never answers", async () => {
    stuck.hangsFromNowOn();
    await person.writes(mia, "Water the tulips");
    await person.sees(mia, "The tulips got water.");
  });
});
