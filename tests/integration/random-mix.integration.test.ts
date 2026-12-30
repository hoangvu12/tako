import { mappedTest } from "../base/mapped-test.ts";
import { RandomMix } from "../base/random-mix.ts";
import { takoForThisFile } from "../base/tako.ts";

const CUTS = ["no cut", "a crash", "off and on"] as const;
const STEPS = { "no cut": 11, "a crash": 2, "off and on": 2 };
const startingNumbers = (process.env.TAKO_RANDOM_MIX ?? "3,9,10,14").split(",").map(Number);
const tako = takoForThisFile({ permissionMode: "full" });

for (const startingNumber of startingNumbers) {
  const cut = CUTS[startingNumber % CUTS.length]!;
  mappedTest("T-B1", ["B1.1"], async (step) => {
    const mix = new RandomMix(tako, startingNumber);
    await mix.begins();
    await step("Nothing keeps working", async () => {
      await mix.does(STEPS[cut]);
      if (cut !== "no cut") await mix.isCutInTheMiddle(cut);
      await mix.does(STEPS[cut]);
      await mix.comesToRest();
    });
    await step("Every message that was sent stands in the chat once, and no deleted, cancelled or replaced one does", () => mix.eachStandsOnce());
    await step("They stand in the order they were sent", () => mix.standInOrder());
    await step("Each was answered once, or the chat says that it was not", () => mix.eachIsAnsweredOnce());
    await step("The AI is never again given what was deleted, cancelled, replaced or reset", () => mix.nothingGoneIsGivenAgain());
    await step("Two pages that lost their connection show what the server has, and so does a page opened new", () => mix.everyPageShowsTheSame());
  }, `starting number ${startingNumber}, ${cut}`);
}
