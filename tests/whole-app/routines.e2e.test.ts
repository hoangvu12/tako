import type { Page } from "playwright-core";
import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";
import { shows } from "../base/window.ts";

const EVERY_DAY = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const tako = takoForThisFile({ permissionMode: "auto" });

mappedTest("T-F4", ["F1.6"], async (step) => {
  const { person } = tako;
  const garden = new PretendService("garden", { get_weather: "reads", order_water: "changes" });
  await person.adds(garden);
  await person.makesBot("Mia", {
    "Look after the garden": async (turn) => {
      await turn.uses("trigger", {
        action: "create", name: "watering", instructions: "Check the weather and order water",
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
  const looked = { tool: "get_weather", input: {} }, ordered = { tool: "order_water", input: { litres: 5 } };
  const opensRoutine = async (app: Page, name: string) => {
    await app.getByRole("button", { name: "Open Mia's profile" }).click();
    await app.getByRole("button", { name }).click();
  };

  const app = await person.opensTheApp();
  const routine = app.getByRole("tabpanel", { name: "watering" }), runs = routine.getByRole("listitem");
  await step("A routine asked for in the chat has a page of its own", async () => {
    const message = app.getByRole("textbox", { name: "Message Mia" });
    await message.fill("Look after the garden");
    await message.press("Enter");
    await opensRoutine(app, "watering, Every day at 9 AM");
    await shows(routine.getByRole("button", { name: "Run now" }));
  });
  await step("Test reads, and sends or changes nothing", async () => {
    await routine.getByRole("button", { name: "Routine actions" }).click();
    await app.getByRole("menuitem", { name: "Test" }).click();
    await shows(runs.filter({ hasText: "I would order water." }));
    expect(garden.got).toEqual([looked]);
  });
  await step("Run now does the work, and the run stands under Recent runs", async () => {
    const time = routine.getByRole("textbox", { name: "Time" });
    await time.fill("7:30 AM");
    await time.press("Enter");
    await routine.getByRole("button", { name: "Run now" }).click();
    await shows(runs.filter({ hasText: "Water is ordered." }));
    expect(garden.got).toEqual([looked, looked, ordered]);
  });
  await step("The changed time stays", async () => {
    await opensRoutine(await person.opensTheApp(), "watering, Every day at 7:30 AM");
  });
});
