import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { AiFails } from "../base/pretend-ai.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });
const SO_MUCH_THAT_THE_LAST_WORDS_ARE_NOT_ALL = 400;
const TRAINS = "Takes the night train to work.";

mappedTest("T-A16", ["A11.1"], async (step) => {
  const { person } = tako;
  let knows = "";
  const mia = await person.makesBot("Mia", {
    "I take the night train": async (turn) => {
      await turn.uses("memory_update", { action: "write", type: "user_profile", fact: TRAINS });
      return "Good to know.";
    },
    "My cat is called": async () => "A fine name.",
    "What do you know": async (turn) => { knows = turn.knows + await turn.uses("recall_memory", { query: "train" }); return "Little."; },
  }, "program");
  await person.writes(mia, "I take the night train");
  await person.seesTheEndOfTheTurn(mia, "Good to know.");
  await person.writes(mia, "My cat is called Bartholomew");
  await person.seesTheEndOfTheTurn(mia, "A fine name.");
  await person.asks("POST", `/api/bots/${mia.id}/clear`, { threadId: mia.threadId });
  await step("After a reset the bot no longer knows what was said before, and still knows what it remembers", async () => {
    await person.writes(mia, "What do you know?");
    await person.sees(mia, "Little.");
    expect(knows).not.toContain("Bartholomew");
    expect(knows).toContain(TRAINS);
  });
});

mappedTest("T-A17", ["A11.2"], async (step) => {
  const { person } = tako;
  let knows = "", times = 0;
  const ben = await person.makesBot("Ben", {
    "My boat is called": async () => "A fine boat.",
    "The harbour closes": async () => "Noted.",
    "When do I have to be back": async (turn) => {
      times += 1;
      if (times === 1) throw new AiFails("prompt is too long: 210000 tokens > 200000 maximum");
      knows = turn.knows;
      return "By nine.";
    },
  });
  await person.writes(ben, `My boat is called Seagull. ${"The sea is wide. ".repeat(SO_MUCH_THAT_THE_LAST_WORDS_ARE_NOT_ALL)}`);
  await person.seesTheEndOfTheTurn(ben, "A fine boat.");
  await person.writes(ben, "The harbour closes at nine");
  await person.seesTheEndOfTheTurn(ben, "Noted.");
  await step("A chat that is too long for the AI is shortened once, and the same message is answered", async () => {
    await person.writes(ben, "When do I have to be back?");
    await person.sees(ben, "By nine.");
    expect(times).toBe(2);
  });
  await step("What the person said themselves the bot still knows", async () => {
    expect(knows).toContain("The harbour closes at nine");
    expect(knows).toContain("Seagull");
  });
});
