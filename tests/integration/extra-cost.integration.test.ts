import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });

mappedTest("T-J5", ["J4.2-fast"], async (step) => {
  const { person } = tako;
  let answers = 0;
  await person.looksAtTheModelsOf("claude");
  const ann = await person.makesBot("Ann", {
    "How fast": async ({ isInFastMode }) => `${isInFastMode ? "Fast" : "Normal"}, answer ${++answers}.`,
  }, "program");
  const says = async (answer: string) => {
    await person.writes(ann, "How fast are you?");
    await person.seesTheEndOfTheTurn(ann, answer);
  };

  await step("Fast mode, which costs extra, is on for the bot that the person switched it on for", async () => {
    await says("Normal, answer 1.");
    await person.choosesTheSpeedOf(ann, "fast");
    await says("Fast, answer 2.");
  });
  await step("Switched off again, it is off", async () => {
    await person.choosesTheSpeedOf(ann, "normal");
    await says("Normal, answer 3.");
  });
});
