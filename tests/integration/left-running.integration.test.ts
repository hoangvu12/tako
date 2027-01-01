import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { ProgramLeftRunning } from "../base/program-left-running.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full", botsLeaveProgramsRunning: true });
const A_PROGRAM_AND_ITS_HELPER = 2;

const isStartedBy = async (name: string) => {
  const program = new ProgramLeftRunning(), command = await program.command();
  let id = "";
  const bot = await tako.person.makesBot(name, {
    "Watch the door": async (turn) => {
      [, id] = /\(id ([\w-]+)\)/.exec(await turn.uses("background_job", { action: "start", label: "The door", command }))!;
      return "I watch it.";
    },
    "That is enough": async (turn) => { await turn.uses("background_job", { action: "stop", id }); return "I stopped."; },
  });
  await tako.person.writes(bot, "Watch the door");
  await tako.person.seesTheEndOfTheTurn(bot, "I watch it.");
  return { bot, program };
};
const runsOnce = async ({ program }: { program: ProgramLeftRunning }, start: number) => await tako.person.findsOut(`it runs once after start ${start}`, async () =>
  expect(program).toMatchObject({ running: A_PROGRAM_AND_ITS_HELPER, begun: start * A_PROGRAM_AND_ITS_HELPER }));
const isGone = async ({ program }: { program: ProgramLeftRunning }) => await tako.person.findsOut("it is gone", async () => expect(program.running).toBe(0));
const isStoppedByItsBot = async ({ bot, program }: { bot: WireBot; program: ProgramLeftRunning }) => {
  await tako.person.writes(bot, "That is enough");
  await tako.person.sees(bot, "I stopped.");
  await isGone({ program });
};

mappedTest("T-C7", ["C6.1"], async (step) => {
  const ann = await isStartedBy("Ann");

  await step("The program runs on after the bot's answer, and once again when Tako was off and on", async () => {
    await runsOnce(ann, 1);
    await tako.isSwitchedOffAndOn();
    await runsOnce(ann, 2);
  });
});

mappedTest("T-C7", ["C6.1-power-cut"], async (step) => {
  const { person } = tako;
  const [mia, leo, kim] = await Promise.all([isStartedBy("Mia"), isStartedBy("Leo"), isStartedBy("Kim")]);
  await Promise.all([mia, leo, kim].map((one) => runsOnce(one, 1)));

  await step("Stopped by the bot, it is gone with the helper it started", async () => {
    await isStoppedByItsBot(mia);
  });
  await step("So is the program of a bot that is deleted", async () => {
    await person.asks("DELETE", `/api/bots/${leo.bot.id}`);
    await isGone(leo);
  });
  await step("After a power cut the one that is left runs once, and those that are gone do not come back", async () => {
    await tako.isKilledAndStartsAgain();
    await runsOnce(kim, 2);
    await isStoppedByItsBot(kim);
    for (const { program } of [mia, leo]) expect(program).toMatchObject({ running: 0, begun: A_PROGRAM_AND_ITS_HELPER });
  });
});
