import type { WireBot } from "../../packages/shared/wire.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });

mappedTest("T-J4", ["J4.1"], async (step) => {
  const { person } = tako;
  const mia = await person.makesBot("Mia", { "Who are you": async () => "The first model.", "And now": async () => "Still the first." });
  const noa = (await person.asks<{ bot: WireBot }>("POST", "/api/bots", { name: "Noa", modelSelection: mia.modelSelection })).bot;
  await person.writes(mia, "Who are you?");
  await person.seesTheEndOfTheTurn(mia, "The first model.");
  await step("Another model answers the very next message, and the other bots keep theirs", async () => {
    await person.givesAnAiTo(mia, { "And now": async () => "The second model." });
    await person.writes(mia, "And now?");
    await person.seesTheEndOfTheTurn(mia, "The second model.");
    await person.writes(noa, "And now?");
    await person.seesTheEndOfTheTurn(noa, "Still the first.");
  });
});
