import type { Page } from "playwright-core";
import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";
import { shows } from "../base/window.ts";

const EVERY_DAY = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const tako = takoForThisFile({ permissionMode: "auto" });

const looked = { tool: "get_weather", input: {} }, ordered = { tool: "order_water", input: { litres: 5 } };
const looksAfterTheGarden = async (name: string) => {
  const garden = new PretendService("garden", { get_weather: "reads", order_water: "changes" });
  await tako.person.adds(garden);
  const bot = await tako.person.makesBot(name, {
    "Look after the garden": async (turn) => {
      await turn.uses("trigger", {
        action: "create", name: `watering by ${name}`, instructions: "Check the weather and order water",
        when: "schedule", schedule: { type: "weekly", time: "09:00", weekdays: EVERY_DAY, timeZone: "UTC" },
      });
      return "I will.";
    },
    "Check the weather and order water": async (turn) => {
      await turn.uses("get_weather", {});
      const answer = await turn.uses("order_water", { litres: 5 });
      return answer.includes("Done.") ? "Water is ordered." : "I would order water.";
    },
  });
  const opensTheRoutine = async (app: Page, at: string) => {
    await app.getByRole("button", { name: `Open ${name}'s profile` }).click();
    await app.getByRole("button", { name: `watering by ${name}, Every day at ${at}` }).click();
    return app.getByRole("tabpanel", { name: `watering by ${name}` });
  };
  return { bot, garden, opensTheRoutine };
};

mappedTest("T-F4", ["F1.6-test"], async (step) => {
  const { garden, opensTheRoutine } = await looksAfterTheGarden("Mia");
  const app = await tako.person.opensTheApp();
  await step("A routine asked for in the chat has a page of its own", async () => {
    const message = app.getByRole("textbox", { name: "Message Mia" });
    await message.fill("Look after the garden");
    await message.press("Enter");
    await shows((await opensTheRoutine(app, "9 AM")).getByRole("button", { name: "Run now" }));
  });
  await step("Test reads, and sends or changes nothing", async () => {
    const routine = app.getByRole("tabpanel", { name: "watering by Mia" });
    await routine.getByRole("button", { name: "Routine actions" }).click();
    await app.getByRole("menuitem", { name: "Test" }).click();
    await shows(routine.getByRole("listitem").filter({ hasText: "I would order water." }));
    expect(garden.got).toEqual([looked]);
  });
});

mappedTest("T-F4", ["F1.6-run"], async (step) => {
  const { person } = tako, { bot: noa, garden, opensTheRoutine } = await looksAfterTheGarden("Noa");
  await person.writes(noa, "Look after the garden");
  await person.sees(noa, "I will.");
  const app = await person.opensTheApp();
  await app.getByRole("button", { name: "Noa" }).first().click();
  const routine = await opensTheRoutine(app, "9 AM");

  await step("Run now does the work, and the run stands under Recent runs", async () => {
    const time = routine.getByRole("textbox", { name: "Time" });
    await time.fill("7:30 AM");
    await time.press("Enter");
    await routine.getByRole("button", { name: "Run now" }).click();
    await shows(routine.getByRole("listitem").filter({ hasText: "Water is ordered." }));
    expect(garden.got).toEqual([looked, ordered]);
  });
  await step("The changed time stays", async () => {
    await opensTheRoutine(await person.opensTheApp(), "7:30 AM");
  });
});
