import { expect } from "vite-plus/test";
import { GetsStuck } from "../base/gets-stuck.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });
const MOST_STEPS = 13;
const goesOn = (bot: string, instruction: string) => `<tako-goal>${JSON.stringify({ status: "continue", next: bot, instruction, detail: "Not there yet" })}</tako-goal>`;
const isDone = (detail: string) => `<tako-goal>${JSON.stringify({ status: "completed", detail })}</tako-goal>`;

mappedTest("T-C6", ["C5.1-done"], async (step) => {
  const { person } = tako, asked: string[] = [];
  const mia = await person.makesBot("Mia", {
    "Goal: Pack the boat": async ({ heard }) => {
      asked.push(heard);
      return asked.length < 3 ? `Box ${asked.length} is in.\n${goesOn("Mia", `Carry box ${asked.length + 1}`)}` : `Box 3 is in.\n${isDone("The boat is packed.")}`;
    },
  }, "program");

  await step("It goes on step after step by itself, and says that it is done when it is", async () => {
    await person.setsAGoal(mia, "Pack the boat");
    expect(await person.seesTheGoalEnd(mia, "completed")).toMatchObject({ turnCount: 3, detail: "The boat is packed." });
    expect(asked.slice(1)).toEqual([expect.stringContaining("Carry box 2"), expect.stringContaining("Carry box 3")]);
    expect((await person.chatWith(mia)).filter(({ role, kind }) => role === "bot" && kind === "text").map(({ text }) => text)).toEqual([expect.any(String), ...[1, 2, 3].map((box) => expect.stringContaining(`Box ${box} is in.`))]);
  });
});

mappedTest("T-C6", ["C5.1-limit"], async (step) => {
  const { person } = tako;
  let steps = 0;
  const rex = await person.makesBot("Rex", { "Goal: Find the end of the rainbow": async () => `Not here.\n${goesOn("Rex", `Look behind hill ${++steps}`)}` }, "program");

  await step("It stops by itself at its limit of steps, and says so", async () => {
    await person.setsAGoal(rex, "Find the end of the rainbow");
    expect(await person.seesTheGoalEnd(rex, "limit-reached")).toMatchObject({ turnCount: MOST_STEPS });
    expect(steps).toBe(MOST_STEPS);
  });
});

mappedTest("T-C6", ["C5.1-stop"], async (step) => {
  const { person } = tako, second = new GetsStuck("the second wall");
  let steps = 0;
  const leo = await person.makesBot("Leo", {
    "Goal: Paint the house": async () => {
      steps += 1;
      if (steps === 2) await second.theFirstTime();
      return `Wall ${steps} is done.\n${goesOn("Leo", `Paint wall ${steps + 1}`)}`;
    },
    "What time is it": async () => "It is noon.",
  }, "program");

  await step("Stop ends it for good", async () => {
    await person.setsAGoal(leo, "Paint the house");
    await second.isInTheMiddle();
    await person.stops(leo);
    await person.seesTheGoalEnd(leo, "stopped");
    await person.writes(leo, "What time is it");
    await person.seesTheEndOfTheTurn(leo, "It is noon.");
    await person.waitsUntilFree(leo);
    expect(steps).toBe(2);
    expect((await person.seesTheGoalEnd(leo, "stopped")).turnCount).toBe(2);
  });
});
