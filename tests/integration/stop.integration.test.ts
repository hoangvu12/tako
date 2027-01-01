import { randomUUID } from "node:crypto";
import { expect } from "vite-plus/test";
import { GetsStuck } from "../base/gets-stuck.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { ProgramLeftRunning } from "../base/program-left-running.ts";
import { takoForThisFile } from "../base/tako.ts";
import { withinTimeLeft } from "../base/time-left.ts";

const tako = takoForThisFile({ permissionMode: "full", botsLeaveProgramsRunning: true });
const A_PROGRAM_AND_ITS_HELPER = 2;

const runs = async (program: ProgramLeftRunning) => await tako.person.findsOut("the program and its helper run", async () => expect(program.running).toBe(A_PROGRAM_AND_ITS_HELPER));
const isGone = async (program: ProgramLeftRunning) => await tako.person.findsOut("the program is gone with its helper", async () => expect(program.running).toBe(0));

mappedTest("T-A8", ["A6.1"], async (step) => {
  const { person } = tako, half = "The owl sleeps in the old oak all day.";
  const isStopped = Promise.withResolvers<void>();
  const mia = await person.makesBot("Mia", {
    "Write about the owl": async (turn) => {
      await turn.uses("start_thread", { title: "The owl", message: "Describe the bird" });
      return "A thread writes it.";
    },
    "Describe the bird": async (turn) => {
      turn.writes(half);
      await isStopped.promise;
      turn.writes(" At night it hunts.");
      return "Then it sleeps again.";
    },
    "Which bird": async () => "It is the owl.",
    "finished": async () => "The thread is done.",
  });
  const page = await person.opensAPretendPage();
  await person.writes(mia, "Write about the owl");
  await person.sees(mia, "A thread writes it.");
  const thread = await person.threadOf(mia, "The owl");
  const said = async () => (await person.chatWith(thread)).filter(({ role, kind }) => role === "bot" && kind === "text").map(({ text }) => text);

  await step("Stopped in the middle of an answer, the half that was written stays, nothing comes after it, and the next message is answered", async () => {
    await person.findsOut("the half shows", async () => expect(page.showsBeingWritten(thread)).toBe(half));
    await page.pressesStop(thread);
    await person.findsOut("the half stays", async () => expect(await said()).toEqual([half]));
    isStopped.resolve();
    await person.writes(thread, "Which bird is it");
    await person.sees(mia, "The thread is done.");
    expect(await said()).toEqual([half, "It is the owl."]);
  });
});

mappedTest("T-A9", ["A6.2"], async (step) => {
  const { person } = tako, program = new ProgramLeftRunning(), command = await program.commandThatDetachesItsHelper();
  const ben = await person.makesBot("Ben", { "Open the gate": async (turn) => await turn.uses("shell_run_command", { command }) });

  await step("Stopped while a command runs, the command is gone, and so is what it had sent off on its own", async () => {
    await person.writes(ben, "Open the gate");
    await runs(program);
    await person.stops(ben);
    await isGone(program);
  });
});

mappedTest("T-A9", ["A6.3"], async (step) => {
  const { person } = tako, mill = new ProgramLeftRunning(), pump = new ProgramLeftRunning(), pumpIsGone = Promise.withResolvers<void>();
  const commands = { "The mill": await mill.command(), "The pump": await pump.command() };
  const kim = await person.makesBot("Kim", {
    "Start both": async (turn) => {
      for (const [label, command] of Object.entries(commands)) await turn.uses("background_job", { action: "start", label, command });
      await pumpIsGone.promise;
      return "The mill turns.";
    },
  });

  await step("One command alone is stopped: it is gone, the other one runs on, and so does the bot's work", async () => {
    await person.writes(kim, "Start both");
    await Promise.all([mill, pump].map(runs));
    await person.stopsTheCommand(kim, "The pump");
    await isGone(pump);
    pumpIsGone.resolve();
    await person.seesTheEndOfTheTurn(kim, "The mill turns.");
    expect(mill.running).toBe(A_PROGRAM_AND_ITS_HELPER);
  });
});

mappedTest("T-A9", ["A6.4"], async (step) => {
  const { person } = tako, letters = new GetsStuck("sorting the letters"), ducksAreFed = Promise.withResolvers<void>(), isFeeding = Promise.withResolvers<void>();
  const noa = await person.makesBot("Noa", {
    "Sort the letters": async () => { await letters.theFirstTime(); return "Sorted."; },
    "Feed the ducks": async () => {
      isFeeding.resolve();
      await ducksAreFed.promise;
      return "The ducks are fed.";
    },
  });
  const page = await person.opensAPretendPage();

  await step("A second press that comes late does not stop the work that came next", async () => {
    await person.writes(noa, "Sort the letters");
    await letters.isInTheMiddle();
    const sorting = page.turnOf(noa);
    await page.pressesStop(noa, sorting);
    await page.sends(noa, "Feed the ducks", randomUUID());
    await withinTimeLeft("the ducks are being fed", isFeeding.promise);
    await page.pressesStop(noa, sorting);
    ducksAreFed.resolve();
    await person.seesTheEndOfTheTurn(noa, "The ducks are fed.");
  });
});
