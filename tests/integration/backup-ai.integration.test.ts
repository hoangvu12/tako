import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { LimitReached, type Answers } from "../base/pretend-ai.ts";
import { PretendApp } from "../base/pretend-app.ts";
import { takoForThisFile } from "../base/tako.ts";

const MINUTE = 60_000;
const notes = new PretendApp("notes", { add_note: "changes" });
const tako = takoForThisFile({ permissionMode: "full", offers: notes, hasTheFreeAi: true });

const answersAs = (who: string, asked: string[]): Answers => ({
  "Good": async ({ heard }) => {
    asked.push(who);
    return `${who} heard ${heard.includes("Good evening") ? "good evening" : "good morning"}.`;
  },
});

mappedTest("T-J7", ["J5.2"], async (step) => {
  const { person, clock } = tako;
  const isOver = clock.now() + 10 * MINUTE, asked: string[] = [];
  const mia = await person.makesBot("Mia", {
    "Good": async () => {
      asked.push("her own AI");
      if (clock.now() < isOver) throw new LimitReached(isOver);
      return "My own AI is back.";
    },
  }, await tako.hasAClaudeAccount("home"));
  await person.picksBackups(mia, { answers: answersAs("the backup", asked), ai: await person.connectsClaudeWithAPaidKey("My paid key") });

  await step("When the limit is reached, the backup AI answers the same message once, and the chat says who answers", async () => {
    await person.writes(mia, "Good morning");
    await person.seesTheEndOfTheTurn(mia, "the backup heard good morning.");
    await person.isTold(mia, "My paid key is answering");
    expect(asked).toEqual(["her own AI", "the backup"]);
    expect(await person.hasHeard(mia, "the backup heard good morning.")).toHaveLength(1);
  });

  await step("When the limit is over, the bot is back on its own AI", async () => {
    await clock.goesOnTo(isOver + MINUTE);
    await person.writes(mia, "Good evening");
    await person.sees(mia, "My own AI is back.");
    await person.isTold(mia, "is back on home");
    expect(asked).toEqual(["her own AI", "the backup", "her own AI"]);
  });
});

mappedTest("T-J7", ["J5.2-in-the-middle"], async (step) => {
  const { person, clock } = tako;
  await person.signsInTo(notes, "ada");
  const adds = (text: string) => ({ app: "notes", action: "add_note", input: { text } });
  const ann = await person.makesBot("Ann", {
    "Note the milk": async (turn) => {
      await turn.uses("run_app_action", adds("milk"));
      throw new LimitReached(clock.now() + 60 * MINUTE);
    },
  }, await tako.hasAClaudeAccount("garden"));
  await person.picksBackups(ann, { ai: await person.connectsClaudeWithAPaidKey("My second paid key"), answers: {
    "Note the milk": async (turn) => {
      const isTheMilkNoted = turn.heard.includes("run_app_action") && turn.heard.includes("milk");
      for (const thing of isTheMilkNoted ? ["bread"] : ["milk", "bread"]) await turn.uses("run_app_action", adds(thing));
      return "Both are noted.";
    },
  } });

  await step("Cut off in the middle of its work, the backup AI goes on from there and does nothing a second time", async () => {
    await person.writes(ann, "Note the milk, then the bread");
    await person.seesTheEndOfTheTurn(ann, "Both are noted.");
    expect(notes.got.map(({ input }) => input)).toEqual([{ text: "milk" }, { text: "bread" }]);
  });
});

mappedTest("T-J7", ["J5.2-signed-out"], async (step) => {
  const { person } = tako;
  const asked: string[] = [];
  const work = await tako.hasAClaudeAccount("work"), spare = await tako.hasAClaudeAccount("spare");
  const noa = await person.makesBot("Noa", answersAs("her own AI", asked), work);
  await person.picksBackups(noa, { answers: answersAs("the first backup", asked), ai: spare }, { answers: answersAs("the next backup", asked), ai: await person.connectsClaudeWithAPaidKey("My third paid key") });

  await step("When its AI is signed out and so is the first backup, the next backup answers", async () => {
    tako.claudeAccounts.losesItsSignIn("work");
    tako.claudeAccounts.losesItsSignIn("spare");
    await person.writes(noa, "Good morning");
    await person.seesTheEndOfTheTurn(noa, "the next backup heard good morning.");
    expect(asked).toEqual(["the next backup"]);
  });
});

mappedTest("T-J7", ["J5.3"], async (step) => {
  const { person, clock } = tako;
  const isOver = clock.now() + 10 * MINUTE;
  let asked = 0;
  const kim = await person.makesBot("Kim", {
    "Good morning": async () => {
      asked += 1;
      if (clock.now() < isOver) throw new LimitReached(isOver);
      return "Good morning, late but on my own AI.";
    },
  }, await tako.hasAClaudeAccount("quiet"));
  await person.picksBackups(kim);

  await step("With No backup no other AI answers when the limit is reached", async () => {
    await person.writes(kim, "Good morning");
    await person.isTold(kim, "limit");
    await clock.goesOnTo(isOver + 2 * MINUTE);
    await person.sees(kim, "Good morning, late but on my own AI.");
    expect(asked).toBe(2);
  });
});

mappedTest("T-J7", ["J5.3-ask-me"], async (step) => {
  const { person, clock } = tako;
  const lea = await person.makesBot("Lea", { "Good morning": async () => { throw new LimitReached(clock.now() + 60 * MINUTE); } }, await tako.hasAClaudeAccount("careful"));
  await person.picksBackups(lea);
  await person.asks("PATCH", `/api/bots/${lea.id}`, { limitMode: "ask" });

  await step("With Ask me another AI answers only after the person has said yes", async () => {
    await person.writes(lea, "Good morning");
    const card = await person.isAskedOnACard(lea);
    expect(await person.hasHeard(lea, "The free AI answers.")).toEqual([]);
    await person.answers(lea, card, card.options![0]!);
    await person.seesTheEndOfTheTurn(lea, "The free AI answers.");
    expect(await person.hasHeard(lea, "The free AI answers.")).toHaveLength(1);
  });
});
