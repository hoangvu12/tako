import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { HeldWork } from "../base/held-work.ts";
import { HomeNetwork } from "../base/home-network.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const network = new HomeNetwork();
const desk = takoForThisFile({ permissionMode: "full", standsIn: network });
const attic = takoForThisFile({ permissionMode: "full", standsIn: network });

const makesTwoWhoWrite = async (here: string, there: string) => {
  const receipts: string[] = [];
  const ute: WireBot = await attic.person.makesBot(there, {
    "Count what is on the list": async (turn) => {
      const hasTheList = (await attic.placesWith("Four red chairs")).some((place) => place.includes("from-bots"));
      await turn.uses("message_bot", { bot: rob.id, message: hasTheList ? "Four chairs, from the list" : "There was no list", act: true });
      return "I told them.";
    },
    "Lock the door": async (turn) => {
      await turn.uses("message_bot", { bot: rob.id, message: "The door is locked", act: true });
      return "I locked it.";
    },
  });
  const rob: WireBot = await desk.person.makesBot(here, {
    "Have Ute count": async (turn) => {
      const list = /(\/\S+chairs\.txt)/.exec(await turn.uses("shell_run_command", { command: `echo "Four red chairs" > chairs.txt; echo "$PWD/chairs.txt"` }))![1];
      receipts.push(await turn.uses("message_bot", { bot: there, message: "Count what is on the list", act: true, files: [list] }));
      return "I asked Ute.";
    },
    "Four chairs, from the list": async () => "Ute found four chairs.",
    "There was no list": async () => "The list got lost.",
    "Have the door locked": async (turn) => {
      receipts.push(await turn.uses("message_bot", { bot: there, message: "Lock the door", act: true }));
      return "They hear of it later.";
    },
    "The door is locked": async () => "It is locked now.",
  });
  await Promise.all([desk.person.seesTheBotOfAnotherComputer(ute), attic.person.seesTheBotOfAnotherComputer(rob)]);
  return { ute, rob, receipts };
};

mappedTest("T-D10", ["D7.9-with-a-file"], async (step) => {
  const { rob, receipts } = await makesTwoWhoWrite("Rob", "Ute");

  await step("A message and its file reach a bot on another computer, and the answer comes back once", async () => {
    await desk.person.writes(rob, "Have Ute count");
    await desk.person.sees(rob, "Ute found four chairs.");
    expect(receipts.at(-1)).toContain("delivered");
    await desk.person.seesHowAMessageStands(rob, "answered");
  });
});

mappedTest("T-D10", ["D7.9-while-that-computer-is-off"], async (step) => {
  const { rob: tom, ute: ida, receipts } = await makesTwoWhoWrite("Tom", "Ida");

  await step("While that computer is off the message waits and the bot that wrote it hears so, and it arrives once when the computer is on again", async () => {
    await attic.isSwitchedOff();
    await desk.person.writes(tom, "Have the door locked");
    await desk.person.seesTheEndOfTheTurn(tom, "They hear of it later.");
    expect(receipts.at(-1)).toContain("waiting");
    await desk.person.seesHowAMessageStands(tom, "waiting");
    await attic.isSwitchedOn();
    await desk.person.sees(tom, "It is locked now.");
    await desk.person.seesHowAMessageStands(tom, "answered");
    expect((await attic.person.chatWith(ida)).filter(({ peerAsk, role }) => role === "user" && peerAsk?.botId === tom.id)).toHaveLength(1);
    expect(await desk.person.hasHeard(tom, "It is locked now.")).toHaveLength(1);
  });
});

mappedTest("T-D10", ["D7.12"], async (step) => {
  const hedge = new HeldWork("cutting the hedge");
  const gil = await attic.person.makesBot("Gil", {
    "Cut the hedge": async () => {
      await hedge.isHeldHere();
      return "The hedge is short.";
    },
    "How is it going": async () => "I was stopped.",
  });
  const sue = await desk.person.makesBot("Sue", {
    "Have the hedge cut": async (turn) => {
      await turn.uses("message_bot", { bot: gil.id, message: "Cut the hedge", act: true });
      return "Gil is on it.";
    },
  });
  await desk.person.seesTheBotOfAnotherComputer(gil);

  await step("Stopping the first bot also stops what it asked of a bot on another computer", async () => {
    await desk.person.writes(sue, "Have the hedge cut");
    await hedge.hasBegun();
    await desk.person.seesHowAMessageStands(sue, "working");
    await desk.person.stops(sue);
    await desk.person.seesHowAMessageStands(sue, "stopped");
    await attic.person.writes(gil, "How is it going");
    hedge.goesOn();
    await attic.person.sees(gil, "I was stopped.");
    expect(await attic.person.hasHeard(gil, "The hedge is short.")).toEqual([]);
  });
});
