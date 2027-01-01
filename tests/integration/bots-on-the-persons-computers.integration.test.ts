import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { HeldWork } from "../base/held-work.ts";
import { HomeNetwork } from "../base/home-network.ts";
import { mappedTest } from "../base/mapped-test.ts";
import type { Answer, Turn } from "../base/pretend-ai.ts";
import { takoForThisFile } from "../base/tako.ts";

const THE_ATTIC = "computer-2", MODES = ["supervised", "auto", "full"] as const;
const network = new HomeNetwork();
const desk = takoForThisFile({ permissionMode: "full", standsIn: network });
const attic = takoForThisFile({ permissionMode: "full", standsIn: network }, () => desk.person.seesAnotherComputer());

const puts = (turn: Turn, thing: string) => turn.uses("run_command", { device: THE_ATTIC, command: `printf 'A %s stands here' ${thing} > "$HOME/${thing}.txt"` });
const putsThere = (thing: string): Answer => async (turn) => (await puts(turn, thing)).startsWith(`Ran on ${THE_ATTIC}`) ? `The ${thing} is up there.` : `I could not take the ${thing} there.`;
const standsIn = (tako: typeof desk, thing: string) => tako.filesWith(`A ${thing} stands here`).length > 0;

mappedTest("T-M4", ["M5.1-ask"], async (step) => {
  const { person } = desk;
  const mia = await person.makesBot("Mia", { "Take the lamp up": putsThere("lamp"), "Take the chair up": putsThere("chair") }, "program");
  await person.letsBotsUseTheOtherComputer("ask");

  await step("On a computer set to Ask every time nothing happens before the yes, in Supervised and in Auto", async () => {
    for (const [mode, thing] of [["supervised", "lamp"], ["auto", "chair"]] as const) {
      await person.choosesMode(mode);
      const chat = await person.opensANewChatWith(mia), isThere = async () => standsIn(attic, thing);
      await person.writes(chat, `Take the ${thing} up`);
      const first = await person.isAskedUntil(chat, isThere);
      expect([first?.computer !== undefined, standsIn(attic, thing)]).toEqual([true, false]);
      for (let card = first; card; card = await person.isAskedUntil(chat, isThere)) await person.saysYes(chat, card);
      await person.seesTheEndOfTheTurn(chat, `The ${thing} is up there.`);
    }
  });
});

mappedTest("T-M4", ["M5.1-never"], async (step) => {
  const { person } = desk, sorting = new HeldWork("the sorting");
  const kim = await person.makesBot("Kim", {
    "Take the trunk up": putsThere("trunk"),
    "Have the attic sorted": async (turn) => {
      await turn.uses("start_thread", { title: "Sorting", message: "Sort the attic", device: THE_ATTIC });
      return "It is being sorted.";
    },
    "Sort the attic": async () => { await sorting.isHeldHere(); return "All sorted."; },
    "Never allow": async () => "You don't let me work there.",
  }, "program");
  await person.choosesMode("full");

  await step("Set to Never allow, a bot's work there ends at once", async () => {
    await person.letsBotsUseTheOtherComputer("always");
    await attic.person.looksAtTheModelsOf("claude");
    await person.writes(kim, "Have the attic sorted");
    await sorting.hasBegun();
    await person.letsBotsUseTheOtherComputer("never");
    await person.sees(kim, "You don't let me work there.");
  });
  await step("No mode gets round Never allow", async () => {
    for (const mode of MODES) {
      await person.choosesMode(mode);
      const chat: WireBot = await person.opensANewChatWith(kim);
      await person.writes(chat, "Take the trunk up");
      await person.seesTheEndOfTheTurn(chat, "I could not take the trunk there.");
    }
    expect(standsIn(attic, "trunk")).toBe(false);
  });
});

mappedTest("T-M4", ["M5.2"], async (step) => {
  const { person } = desk;
  const leo = await person.makesBot("Leo", { "Take the globe up": putsThere("globe"), "Take the map up": putsThere("map") }, "program");
  await person.choosesMode("full");
  await person.letsBotsUseTheOtherComputer("always");

  await step("The work lands on the computer that was chosen, and not on the one the bot lives on", async () => {
    await person.writes(leo, "Take the globe up");
    await person.seesTheEndOfTheTurn(leo, "The globe is up there.");
    expect([standsIn(attic, "globe"), standsIn(desk, "globe")]).toEqual([true, false]);
  });
  await step("When that computer is off, the bot says so and does the work nowhere else", async () => {
    await attic.isSwitchedOffAndOn(async () => {
      await person.writes(leo, "Take the map up");
      await person.seesTheEndOfTheTurn(leo, "I could not take the map there.");
    });
    expect([standsIn(attic, "map"), standsIn(desk, "map")]).toEqual([false, false]);
  });
});

mappedTest("T-N7", ["N6.1"], async (step) => {
  const there = await desk.person.theOtherComputer();

  await step("A program that a bot runs is refused the screen of another computer, and is not told whether it is shared, while the person's own request goes there", async () => {
    for (const [asks, body] of [["open", {}], ["still", { display: "1" }], ["watch", { id: "a", display: "1", offer: "v=0" }], ["sharing", { on: true }]] as const) {
      expect((await desk.answersAProgram("POST", `/api/screens/${there}/${asks}`, body)).status, asks).toBe(403);
    }
    expect(await desk.person.isRefused("POST", `/api/screens/${there}/open`, {})).toContain(`the app on ${THE_ATTIC} isn't running`);
  });
});
