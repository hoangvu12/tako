import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { HeldWork } from "../base/held-work.ts";
import { HomeNetwork } from "../base/home-network.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const network = new HomeNetwork();
const desk = takoForThisFile({ permissionMode: "full", standsIn: network });
const attic = takoForThisFile({ permissionMode: "full", standsIn: network });

mappedTest("T-D10", ["D7.9"], async (step) => {
  const receipts: string[] = [];
  const ute: WireBot = await attic.person.makesBot("Ute", {
    "Count what is on the list": async (turn) => {
      const hasTheList = (await attic.placesWith("Four red chairs")).some((place) => place.includes("from-bots"));
      await turn.uses("message_bot", { bot: rob.id, message: hasTheList ? "Four chairs, from the list" : "There was no list", act: true });
      return "I told Rob.";
    },
    "Lock the door": async (turn) => {
      await turn.uses("message_bot", { bot: rob.id, message: "The door is locked", act: true });
      return "I locked it.";
    },
  });
  const rob: WireBot = await desk.person.makesBot("Rob", {
    "Have Ute count": async (turn) => {
      const list = /(\/\S+chairs\.txt)/.exec(await turn.uses("shell_run_command", { command: `echo "Four red chairs" > chairs.txt; echo "$PWD/chairs.txt"` }))![1];
      receipts.push(await turn.uses("message_bot", { bot: "Ute", message: "Count what is on the list", act: true, files: [list] }));
      return "I asked Ute.";
    },
    "Four chairs, from the list": async () => "Ute found four chairs.",
    "There was no list": async () => "The list got lost.",
    "Have the door locked": async (turn) => {
      receipts.push(await turn.uses("message_bot", { bot: "Ute", message: "Lock the door", act: true }));
      return "Ute hears of it later.";
    },
    "The door is locked": async () => "Ute locked the door.",
  });
  await Promise.all([desk.person.seesTheBotOfAnotherComputer(ute), attic.person.seesTheBotOfAnotherComputer(rob)]);

  await step("A message and its file reach a bot on another computer, and the answer comes back once", async () => {
    await desk.person.writes(rob, "Have Ute count");
    await desk.person.sees(rob, "Ute found four chairs.");
    expect(receipts.at(-1)).toContain("delivered");
    await desk.person.seesHowAMessageStands(rob, "answered");
  });

  await step("While that computer is off the message waits and the bot that wrote it hears so, and it arrives once when the computer is on again", async () => {
    await attic.person.seesTheEndOfTheTurn(ute, "I told Rob.");
    await attic.isSwitchedOff();
    await desk.person.writes(rob, "Have the door locked");
    await desk.person.seesTheEndOfTheTurn(rob, "Ute hears of it later.");
    expect(receipts.at(-1)).toContain("waiting");
    await desk.person.seesHowAMessageStands(rob, "waiting");
    await attic.isSwitchedOn();
    await desk.person.sees(rob, "Ute locked the door.");
    await desk.person.seesHowAMessageStands(rob, "answered");
    expect((await attic.person.chatWith(ute)).filter(({ peerAsk, role }) => role === "user" && peerAsk?.botId === rob.id)).toHaveLength(2);
    expect(await desk.person.hasHeard(rob, "Ute locked the door.")).toHaveLength(1);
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
