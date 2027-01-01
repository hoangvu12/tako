import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { ProgramLeftRunning } from "../base/program-left-running.ts";
import { takoForThisFile } from "../base/tako.ts";

const MINUTE = 60_000;
const tako = takoForThisFile({ permissionMode: "full", botsLeaveProgramsRunning: true });

const hasWork = async (name: string) => {
  const { person } = tako, did: string[] = [], routine = `${name}'s plants`;
  const bot = await person.makesBot(name, {
    "Keep my recipe": async () => `${name} keeps the plum cake.`,
    "Water the plants": async () => { did.push("plants"); return `${name} watered the plants.`; },
    "Open the door": async () => { did.push("door"); return `${name} opened the door.`; },
  });
  await person.writes(bot, "Keep my recipe");
  await person.seesTheEndOfTheTurn(bot, `${name} keeps the plum cake.`);
  await person.makesRoutineEvery(10, bot, routine, "Water the plants");
  return { bot, did, routine, door: await person.makesAWebAddress(bot, `${name}'s door`, "Open the door") };
};
const routines = async () => (await tako.person.asks<{ routines: { name: string }[] }>("GET", "/api/routines")).routines.map(({ name }) => name);
const webAddresses = async () => (await tako.person.asks<{ webhooks: { name: string }[] }>("GET", "/api/webhooks")).webhooks.map(({ name }) => name);
const isInTheList = async ({ id }: WireBot) => (await tako.person.asks<{ bots: WireBot[] }>("GET", "/api/bots")).bots.some((bot) => bot.id === id);

mappedTest("T-D4", ["D4.1"], async (step) => {
  const { person, clock } = tako;
  const leo = await hasWork("Leo"), kim = await hasWork("Kim");

  await step("When the disk refuses to save that a bot is deleted, the bot, its chat and its routine are all still there", async () => {
    await tako.whileItCannotSaveIts("bots", async () => { await person.isRefused("DELETE", `/api/bots/${leo.bot.id}`); });
    expect(await isInTheList(leo.bot)).toBe(true);
    expect(await person.hasHeard(leo.bot, "Leo keeps the plum cake.")).toHaveLength(1);
    expect(await routines()).toContain(leo.routine);
    expect(await leo.door.takes("Good morning")).toBe(true);
    await person.findsOut("Leo opens the door", async () => expect(leo.did).toEqual(["door"]));
    await person.waitsUntilFree(leo.bot);
  });
  await step("A second try deletes it with its chat, its routine and its web address, and nothing of it runs any more", async () => {
    await person.asks("DELETE", `/api/bots/${leo.bot.id}`);
    expect(await isInTheList(leo.bot)).toBe(false);
    expect(tako.store.holds("Leo keeps the plum cake.")).toBe(false);
    expect(await routines()).not.toContain(leo.routine);
    expect(await webAddresses()).toEqual(["Kim's door"]);
    expect(await leo.door.takes("Good evening")).toBe(false);
    await clock.goesOnTo(clock.now() + 11 * MINUTE);
    await person.findsOut("Kim waters the plants", async () => expect(kim.did).toContain("plants"));
    expect(leo.did).toEqual(["door"]);
  });
  await step("Every other bot has its chat, its routine and its web address as before", async () => {
    expect(await person.hasHeard(kim.bot, "Kim keeps the plum cake.")).toHaveLength(1);
    expect(await routines()).toContain(kim.routine);
    expect(await kim.door.takes("Good morning")).toBe(true);
    await person.findsOut("Kim opens the door", async () => expect(kim.did).toEqual(["plants", "door"]));
  });
});

mappedTest("T-D4", ["D4.2"], async (step) => {
  const { person, clock } = tako;
  const program = new ProgramLeftRunning(), command = await program.command(), did: string[] = [];
  const does = (what: string) => async () => { did.push(what); return `Done: ${what}.`; };
  const mia = await person.makesBot("Mia", {
    "Watch the oven, and come back about the cake": async (turn) => {
      await turn.uses("background_job", { action: "start", label: "The oven", command });
      await turn.uses("wait_until", { label: "cake", kind: "time", at: new Date(clock.now() + 15 * MINUTE).toISOString(), follow_up: "Speak of the cake" });
      return "I will.";
    },
    "Speak of the cake": does("cake"),
    "Water the plants": does("plants"),
    "Read the news": does("news"),
    "Open the door": does("door"),
  });
  await person.writes(mia, "Watch the oven, and come back about the cake");
  await person.seesTheEndOfTheTurn(mia, "I will.");
  await person.makesRoutineEvery(10, mia, "plants", "Water the plants");
  await person.makesRoutineEvery(10, mia, "news", "Read the news");
  await person.pausesRoutine("news");
  const door = await person.makesAWebAddress(mia, "door", "Open the door");
  await person.findsOut("the program runs", async () => expect(program.running).toBeGreaterThan(0));

  await step("While a bot is in the archive nothing of it runs: no routine, web address, reminder or program", async () => {
    await person.archives(mia);
    await person.findsOut("the program has ended", async () => expect(program.running).toBe(0));
    expect(await door.takes("Good morning")).toBe(false);
    await clock.goesOnTo(clock.now() + 35 * MINUTE);
    expect(did).toEqual([]);
  });
  await step("Taken out again, a routine that missed several times runs once, and the reminder comes once and says that it is late", async () => {
    await person.takesOutOfTheArchive(mia);
    await person.findsOut("both have come", async () => expect(did.toSorted()).toEqual(["cake", "plants"]));
    await person.isTold(mia, "“cake” is late because the bot was archived");
  });
  await step("Its chat is there, its web address and its program work again, and what was paused before stays paused", async () => {
    expect(await person.hasHeard(mia, "I will.")).toHaveLength(1);
    await person.findsOut("the program runs again", async () => expect(program.running).toBeGreaterThan(0));
    expect(await door.takes("Good morning")).toBe(true);
    await person.findsOut("she opens the door", async () => expect(did).toContain("door"));
    await clock.goesOnTo(clock.now() + 11 * MINUTE);
    await person.findsOut("the routine goes on", async () => expect(did.toSorted()).toEqual(["cake", "door", "plants", "plants"]));
  });
});
