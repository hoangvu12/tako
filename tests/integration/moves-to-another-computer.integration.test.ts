import { randomBytes } from "node:crypto";
import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { GitFolder } from "../base/git-folder.ts";
import { HomeNetwork } from "../base/home-network.ts";
import { mappedTest } from "../base/mapped-test.ts";
import type { Answers } from "../base/pretend-ai.ts";
import { takoForThisFile, type Tako } from "../base/tako.ts";

const KILOBYTE = 1_024, THE_DESK = "computer-1", THE_ATTIC = "computer-2", HOUR = 60;
const network = new HomeNetwork();
const desk = takoForThisFile({ permissionMode: "full", standsIn: network, hasGit: true });
const attic = takoForThisFile({ permissionMode: "full", standsIn: network, hasGit: true });

const hasThings = async (name: string) => {
  const { person } = desk, fact = `${name} waters the Garden on Mondays`, file = `${name}'s seeds`;
  await person.seesAnotherComputer();
  await attic.person.looksAtTheModelsOf("claude");
  const bot = await person.makesBot(name, {
    "Settle in": async (turn) => {
      await turn.uses("memory_update", { action: "write", type: "workstream", meta: { name: "Garden" }, fact });
      new GitFolder(turn.worksIn).writes("seeds.txt", file);
      return "I am settled.";
    },
    "What is in your file": async (turn) => `It says: ${new GitFolder(turn.worksIn).reads("seeds.txt")}`,
  }, "program");
  const harvest = await person.uploads("harvest.txt", "text/plain", Buffer.from(randomBytes(600 * KILOBYTE).toString("base64")));
  await person.writes(bot, `Settle in\n${harvest.line}`);
  await person.seesTheEndOfTheTurn(bot, "I am settled.");
  await person.makesRoutineEvery(HOUR, bot, `${name}'s round`, "Go round");
  await person.silences(bot);
  return { bot, hasAllOfItOn: async (computer: Tako) => {
    const there = computer.person;
    expect(await there.hasHeard(bot, "I am settled.")).toHaveLength(1);
    expect((await there.whatItRemembers(bot)).facts.map(({ text }) => text)).toContain(fact);
    const { routines } = await there.asks<{ routines: { name: string; enabled: boolean; botId: string }[] }>("GET", "/api/routines");
    expect(routines.filter(({ botId }) => botId === bot.id)).toEqual([expect.objectContaining({ name: `${name}'s round`, enabled: true })]);
    const { bots } = await there.asks<{ bots: (WireBot & { notifications?: boolean })[] }>("GET", "/api/bots");
    expect(bots.find(({ id }) => id === bot.id)!.notifications).toBe(false);
    await there.writes(bot, "What is in your file?");
    await there.seesTheEndOfTheTurn(bot, `It says: ${file}`);
  } };
};
const livesOn = async (name: string) => (await Promise.all([desk, attic].map(async (computer) => (await computer.person.botsThatLiveHere()).includes(name) ? [computer] : []))).flat();

mappedTest("T-N6", ["N5.1"], async (step) => {
  const { bot, hasAllOfItOn } = await hasThings("Mia");

  await step("A bot that has moved has its chat, memory, file, routine and settings there, works there, and is no longer here", async () => {
    await desk.person.movesToTheOtherComputer(bot);
    await desk.person.seesTheMoveOf(bot, "moved");
    expect(await livesOn("Mia")).toEqual([attic]);
    await hasAllOfItOn(attic);
  });
});

mappedTest("T-N6", ["N5.2-line"], async (step) => {
  const { bot, hasAllOfItOn } = await hasThings("Ben");

  await step("When the line breaks in the middle, the bot lives on where it was with all it had, and the next try moves it", async () => {
    network.line.stopsAfter(200 * KILOBYTE);
    await desk.person.movesToTheOtherComputer(bot);
    await network.line.isInTheMiddle();
    network.line.isCut();
    await desk.person.seesTheMoveOf(bot, "failed");
    expect(await livesOn("Ben")).toEqual([desk]);
    await hasAllOfItOn(desk);
    network.line.isMended();
    await desk.person.seesAnotherComputer();
    await desk.person.movesToTheOtherComputer(bot);
    await desk.person.seesTheMoveOf(bot, "moved");
    expect(await livesOn("Ben")).toEqual([attic]);
  });
});

mappedTest("T-N6", ["N5.2-killed"], async (step) => {
  const { bot, hasAllOfItOn } = await hasThings("Kim");

  await step("When the other computer is killed in the middle, the bot lives in one place, with all it had", async () => {
    network.line.stopsAfter(200 * KILOBYTE);
    await desk.person.movesToTheOtherComputer(bot);
    await network.line.isInTheMiddle();
    const isBack = attic.isKilledAndStartsAgain();
    network.line.goesOn();
    await isBack;
    await desk.person.findsOut("the move has ended", async () => expect((await desk.person.asks<{ move: { state: string } }>("GET", `/api/device-moves/${bot.id}`)).move.state).toMatch(/moved|failed/));
    const [home, ...others] = await livesOn("Kim");
    expect(others).toEqual([]);
    await hasAllOfItOn(home!);
  });
});

const hasAThread = async (name: string) => {
  const { person } = desk, folder = desk.hasAProject(name.toLowerCase());
  const worksIn: string[] = [];
  const answers: Answers = {
    "Look at the beds": async (turn) => { worksIn.push(turn.worksIn); return "Two beds."; },
    "Go on with the beds": async (turn) => { worksIn.push(turn.worksIn); return "Three beds."; },
    "Read me the plan": async (turn) => { worksIn.push(turn.worksIn); return new GitFolder(turn.worksIn).reads("plan.txt") ?? "There is no plan."; },
  };
  await person.seesAnotherComputer();
  const bot = await person.makesBot(name, answers, "program");
  folder.writes("plan.txt", "A plan for the beds");
  folder.writes("map.txt", randomBytes(400 * KILOBYTE).toString("base64"));
  folder.commits();
  folder.writes("plan.txt", "A plan, half changed");
  folder.writes(".env", "KEY=plum-tree-7");
  const thread = await person.opensAThreadIn(folder, bot, "Beds");
  await person.writes(thread, "Look at the beds");
  await person.seesTheEndOfTheTurn(thread, "Two beds.");
  const goesOnIn = async () => {
    await person.writes(thread, "Go on with the beds");
    await person.seesTheEndOfTheTurn(thread, "Three beds.");
    expect(await person.hasHeard(thread, "Two beds.")).toHaveLength(1);
    const place = new GitFolder(worksIn.at(-1)!);
    expect({ plan: place.reads("plan.txt"), lastCommit: place.git("log", "-1", "--format=%H") }).toEqual({ plan: "A plan, half changed", lastCommit: folder.git("log", "-1", "--format=%H") });
    return place;
  };
  return { thread, folder, worksIn, goesOnIn };
};

mappedTest("T-N6", ["N7.1"], async (step) => {
  const { thread, folder, worksIn, goesOnIn } = await hasAThread("Lea");
  let place = folder;

  await step("A thread that has moved has its chat, its commits and its unfinished change there, and the next message goes on there", async () => {
    await desk.person.movesTheThreadTo(THE_ATTIC, thread);
    await desk.person.seesTheThreadHave("moved", thread);
    place = await goesOnIn();
    expect(place.path).not.toBe(folder.path);
  });
  await step("Its file with secrets stays behind", async () => {
    expect(place.reads(".env")).toBeUndefined();
    expect(folder.reads(".env")).toBe("KEY=plum-tree-7");
  });
  await step("Moved back home, it has what was done there", async () => {
    place.writes("plan.txt", "A plan, finished there");
    await desk.person.movesTheThreadTo(THE_DESK, thread);
    await desk.person.seesTheThreadHave("moved", thread, 2);
    await desk.person.writes(thread, "Read me the plan");
    await desk.person.seesTheEndOfTheTurn(thread, "A plan, finished there");
    expect(worksIn.at(-1)).not.toBe(place.path);
  });
});

mappedTest("T-N6", ["N7.2"], async (step) => {
  const { thread, folder, goesOnIn } = await hasAThread("Noa");

  await step("When the line breaks in the middle, the thread works on where it was with all it had, and its chat says that it stayed", async () => {
    network.line.stopsAfter(150 * KILOBYTE);
    await desk.person.movesTheThreadTo(THE_ATTIC, thread);
    await network.line.isInTheMiddle();
    network.line.isCut();
    await desk.person.seesTheThreadHave("stayed", thread);
    network.line.isMended();
    expect((await goesOnIn()).path).toBe(folder.path);
  });
});
