import { expect } from "vite-plus/test";
import { GetsStuck } from "../base/gets-stuck.ts";
import { mappedTest, type Step } from "../base/mapped-test.ts";
import { PretendAcpProgram } from "../base/pretend-acp-program.ts";
import type { Answers } from "../base/pretend-ai.ts";
import { PretendCodex } from "../base/pretend-codex.ts";
import { PretendMuseCode } from "../base/pretend-muse-code.ts";
import { PretendPi } from "../base/pretend-pi.ts";
import { takoForThisFile } from "../base/tako.ts";
import type { LineOf } from "../map/map.ts";
import type { WireBot } from "../../packages/shared/wire.ts";

const withAWayOfTheirOwn = [new PretendCodex(), new PretendPi(), new PretendMuseCode(), PretendAcpProgram.addedByThePerson()];
const withTheSharedWay = [
  new PretendAcpProgram("kimi", "kimi"),
  new PretendAcpProgram("droid", "droid"),
  new PretendAcpProgram("cursor-agent", "cursor"),
  new PretendAcpProgram("copilot", "githubCopilot", "--acp"),
  new PretendAcpProgram("dsh", "deepseek"),
];
const tako = takoForThisFile({ permissionMode: "supervised", engines: [...withAWayOfTheirOwn, ...withTheSharedWay] });

const FACT = "The Garden has a plum tree by the gate";
const answersOfABotAtWork = (stars: GetsStuck): Answers => ({
  "by the gate": async (turn) => {
    await turn.uses("memory_update", { action: "write", type: "workstream", meta: { name: "Garden" }, fact: FACT });
    return "I will remember the tree.";
  },
  "Open the shed": async (turn) => await turn.mayRun("open-the-shed") ? "The shed is open." : "The shed stays shut.",
  "Count the stars": async () => {
    await stars.theFirstTime();
    return "There are nine.";
  },
  "Are you there": async () => "I am here.",
  "have you count": async ({ knows }) => knows.includes("Count the stars") ? "The stars." : "You had me count nothing.",
});
const isAnswered = async (bot: WireBot, words: string, answer: string) => {
  await tako.person.writes(bot, words);
  await tako.person.seesTheEndOfTheTurn(bot, answer);
};

async function asksAndStops(step: Step<LineOf<"T-J3", "J3.1-claude">>, bot: WireBot, stars: GetsStuck): Promise<void> {
  const { person } = tako;

  await step("A step that needs a yes waits for it", async () => {
    await person.writes(bot, "Open the shed");
    const card = await person.isAskedOnACard(bot);
    expect(await person.hasHeard(bot, "The shed is open.")).toEqual([]);
    await person.saysYes(bot, card);
    await person.seesTheEndOfTheTurn(bot, "The shed is open.");
  });
  await step("Stop ends its work, and it hears the next message", async () => {
    await person.writes(bot, "Count the stars");
    await stars.isInTheMiddle();
    await person.stops(bot);
    await isAnswered(bot, "Are you there?", "I am here.");
  });
}

for (const { chosen } of withAWayOfTheirOwn) {
  mappedTest("T-J3", ["J3.1"], async (step) => {
    const { person } = tako, stars = new GetsStuck("counting the stars");
    await person.looksAtTheModelsOf(chosen.id);
    const mia = await person.makesBot("Mia", answersOfABotAtWork(stars), chosen);

    await step("It answers, and does something in Tako", async () => {
      await isAnswered(mia, "There is a plum tree by the gate", "I will remember the tree.");
      expect((await person.whatItRemembers(mia)).facts.map(({ text }) => text)).toContain(FACT);
    });
    await asksAndStops(step, mia, stars);
    await step("After a restart it still knows what was said", async () => {
      await tako.isSwitchedOffAndOn();
      await isAnswered(mia, "What did I have you count?", "The stars.");
    });
  }, chosen.id);
}

mappedTest("T-J3", ["J3.1-claude"], async (step) => {
  const stars = new GetsStuck("counting the stars");
  const noa = await tako.person.makesBot("Noa", answersOfABotAtWork(stars), "program");
  await asksAndStops(step, noa, stars);
});

for (const { chosen } of withTheSharedWay) {
  mappedTest("T-J3", ["J3.1-short"], async (step) => {
    const { person } = tako;
    await person.looksAtTheModelsOf(chosen.id);
    const ben = await person.makesBot("Ben", { "Good morning": async () => "Good morning, Ada." }, chosen);

    await step("It starts and answers", async () => {
      await person.writes(ben, "Good morning");
      await person.seesTheEndOfTheTurn(ben, "Good morning, Ada.");
    });
  }, chosen.id);
}
