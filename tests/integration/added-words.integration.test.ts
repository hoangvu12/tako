import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";
import { withinTimeLeft } from "../base/time-left.ts";

const tako = takoForThisFile({ permissionMode: "full" });

for (const ai of ["web", "program"] as const) {
  mappedTest("T-A6", ["A5.1"], async (step) => {
    const { person } = tako;
    const isWriting = Promise.withResolvers<void>(), wordsAreAdded = Promise.withResolvers<void>();
    const isWritingAgain = Promise.withResolvers<void>(), moreWordsAreAdded = Promise.withResolvers<void>();
    const mia = await person.makesBot("Mia", {
      "Count the letters": async () => {
        isWriting.resolve();
        await wordsAreAdded.promise;
        return "There are 12 letters.";
      },
      "Which bots": async (turn) => {
        await turn.uses("list_bots", {});
        isWritingAgain.resolve();
        await moreWordsAreAdded.promise;
        return "Only Mia.";
      },
      "What are you waiting for": async (turn) => {
        await turn.uses("list_waits", {});
        await turn.uses("list_bots", {});
        return "For nothing.";
      },
      "Thank you": async () => "Any time.",
    }, ai);
    const adds = (text: string) => person.asks("POST", `/api/bots/${mia.id}/messages`, { threadId: mia.threadId, text });

    await person.writes(mia, "Count the letters");
    await isWriting.promise;
    await step("Words added while the bot writes its last words are answered, also when it needs a tool for them", async () => {
      await adds("Which bots do I have?");
      wordsAreAdded.resolve();
      await person.sees(mia, "There are 12 letters.");
    });
    await step("So are words added while it writes the end of that answer", async () => {
      await withinTimeLeft("the bot gets the answer of its tool", isWritingAgain.promise);
      await adds("What are you waiting for?");
      moreWordsAreAdded.resolve();
      await person.sees(mia, "Only Mia.");
      await person.sees(mia, "For nothing.");
    });
    await step("Each answer comes once, and then the bot is done", async () => {
      await person.writes(mia, "Thank you");
      await person.seesTheEndOfTheTurn(mia, "Any time.");
      const said = (await person.chatWith(mia)).filter(({ role, kind }) => role === "bot" && kind === "text").map(({ text }) => text);
      expect(said.slice(-4)).toEqual(["There are 12 letters.", "Only Mia.", "For nothing.", "Any time."]);
    });
  }, `AI: ${ai}`);
}
