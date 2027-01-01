import { expect } from "vite-plus/test";
import { HeldWork } from "../base/held-work.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendDiscord } from "../base/pretend-discord.ts";
import { PretendTelegram } from "../base/pretend-telegram.ts";
import { takoForThisFile } from "../base/tako.ts";

const telegram = new PretendTelegram(7000001), discord = new PretendDiscord();
const tako = takoForThisFile({ permissionMode: "full", reaches: [telegram, discord] });
const TRIES_AGAIN_WITHIN_MS = 15_000;
const ada = { id: 501, first_name: "Ada" };

mappedTest("T-H5", ["H7.1"], async (step) => {
  const { person, clock } = tako, museums = new HeldWork("the list of museums");
  const mia = await person.makesBot("Mia", {
    "Good morning": async () => "Good morning, Ada.",
    "List the museums": async () => { await museums.isHeldHere(); return "Two museums are open."; },
    "And on Sunday": async () => "On Sunday only one.",
    "And on Monday": async () => "On Monday none.",
  });
  await person.talksOnTelegram(mia, telegram, ada);

  await step("What the person writes on Telegram is answered there once, and stands in the bot's chat in Tako", async () => {
    telegram.writes(ada, "Good morning");
    await telegram.shows(ada, "Good morning, Ada.");
    await person.sees(mia, "Good morning, Ada.");
    expect(await person.hasHeard(mia, "Good morning, Ada.")).toHaveLength(1);
  });
  await step("When the line to Telegram breaks, the answer and what was written meanwhile come through once afterwards", async () => {
    telegram.writes(ada, "List the museums");
    await museums.hasBegun();
    telegram.isCut();
    museums.goesOn();
    await person.sees(mia, "Two museums are open.");
    await telegram.isSentAMessageInVain();
    telegram.writes(ada, "And on Sunday");
    telegram.isMended();
    await clock.goesOnTo(clock.now() + TRIES_AGAIN_WITHIN_MS, { mayCallsStayOpen: true });
    await telegram.shows(ada, "On Sunday only one.");
    expect(telegram.readBy(ada).slice(-2)).toEqual(["Two museums are open.", "On Sunday only one."]);
  });
  await step("What was written while Tako was off is answered once after its start", async () => {
    await tako.isSwitchedOffAndOn(() => telegram.writes(ada, "And on Monday"));
    await telegram.shows(ada, "On Monday none.");
    telegram.writes(ada, "Good morning");
    await telegram.shows(ada, "Good morning, Ada.", 2);
    expect(telegram.readBy(ada).slice(-4)).toEqual(["Two museums are open.", "On Sunday only one.", "On Monday none.", "Good morning, Ada."]);
  });
  await step("On Discord a message is answered too", async () => {
    await person.talksOnDiscord(mia, discord);
    await discord.writes("Good morning");
    await discord.shows("Good morning, Ada.");
  });
});
