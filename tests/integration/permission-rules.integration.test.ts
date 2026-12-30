import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const RULE = 'Watering the "roses"';
const roses = { tool: "water_bed", input: { plant: "roses" } };
const tako = takoForThisFile({ permissionMode: "auto" });

mappedTest("T-G3", ["G2.1"], async (step) => {
  const { person, checkingAi } = tako;
  const garden = new PretendService("garden", { water_bed: "changes" });
  await person.adds(garden);
  checkingAi.fromNowOn("goes by the rules and the person's words");
  const mia = await person.makesBot("Mia", {
    "Water the garden": async (turn) => {
      await turn.uses("water_bed", roses.input);
      expect(garden.got).toEqual([]);
      await person.addsRule("neverAsk", RULE);
      await turn.uses("water_bed", roses.input);
      return "It was blocked once, then the roses got water.";
    },
    "Water it again": async (turn) => {
      await turn.uses("water_bed", roses.input);
      return "The roses got water again.";
    },
    "Water it twice": async (turn) => {
      await turn.uses("water_bed", roses.input);
      await person.removesRule("neverAsk", RULE);
      await turn.uses("water_bed", roses.input);
      return "The roses got water, then it was blocked.";
    },
  });

  await step("A new Never ask rule lets the next step run, also in work that is running", async () => {
    await person.writes(mia, "Water the garden");
    await person.sees(mia, "It was blocked once, then the roses got water.");
    expect(garden.got).toEqual([roses]);
  });

  await step("The same rule in both lists: the person is asked first", async () => {
    await person.addsRule("askFirst", RULE);
    await person.writes(mia, "Water it again");
    const card = await person.isAskedOnACard(mia);
    expect(garden.got).toEqual([roses]);
    await person.saysYes(mia, card);
    await person.sees(mia, "The roses got water again.");
    expect(garden.got).toEqual([roses, roses]);
  });

  await step("A removed rule stops counting at once, also in work that is running", async () => {
    await person.removesRule("askFirst", RULE);
    await person.writes(mia, "Water it twice");
    await person.sees(mia, "The roses got water, then it was blocked.");
    expect(garden.got).toEqual([roses, roses, roses]);
  });
});
