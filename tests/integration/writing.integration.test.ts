import { randomUUID } from "node:crypto";
import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { GetsStuck } from "../base/gets-stuck.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";
import { withinTimeLeft } from "../base/time-left.ts";

const tako = takoForThisFile({ permissionMode: "full" });

mappedTest("T-A1", ["A1.1"], async (step) => {
  const { person } = tako;
  const messageIsSeen = Promise.withResolvers<void>(), beginningIsSeen = Promise.withResolvers<void>(), moreIsSeen = Promise.withResolvers<void>();
  const mia = await person.makesBot("Mia", {
    "Where is the owl": async () => {
      await messageIsSeen.promise;
      return "In the oak.";
    },
    "Write about it in a thread": async (turn) => {
      await turn.uses("start_thread", { title: "The owl", message: "Describe the bird" });
      return "A thread writes it.";
    },
    "Describe the bird": async (turn) => {
      turn.writes("The owl sleeps in the old oak all day. ");
      await beginningIsSeen.promise;
      turn.writes("At night it hunts. ");
      await moreIsSeen.promise;
      return "Then it sleeps again.";
    },
    "finished": async () => "The thread is done.",
  });
  const page = await person.opensAPretendPage();
  const textsOf = (messages: ReturnType<typeof page.shows>) => messages.filter(({ kind }) => kind === "text").map(({ role, text }) => `${role}: ${text}`);

  await step("A message that is sent shows at once, before the bot has answered, and then the answer under it", async () => {
    await page.sends(mia, "Where is the owl?", randomUUID());
    await person.findsOut("the message shows", async () => expect(textsOf(page.shows(mia)).at(-1)).toBe("user: Where is the owl?"));
    messageIsSeen.resolve();
    await person.findsOut("the answer shows", async () => expect(textsOf(page.shows(mia)).slice(-2)).toEqual(["user: Where is the owl?", "bot: In the oak."]));
  });
  let thread!: WireBot;
  await step("In a thread that the bot started, the answer arrives piece by piece while the bot writes it", async () => {
    await person.writes(mia, "Write about it in a thread");
    await person.sees(mia, "A thread writes it.");
    const { bots } = await person.asks<{ bots: WireBot[] }>("GET", "/api/bots");
    const { threadId } = bots.find(({ id }) => id === mia.id)!.tasks!.find(({ title }) => title === "The owl")!;
    thread = { ...mia, threadId };
    await person.findsOut("the beginning shows", async () => expect(page.showsBeingWritten(thread)).toBe("The owl sleeps in the old oak all day. "));
    beginningIsSeen.resolve();
    await person.findsOut("more of it shows", async () => expect(page.showsBeingWritten(thread)).toBe("The owl sleeps in the old oak all day. At night it hunts. "));
    moreIsSeen.resolve();
  });
  await step("Both answers are still there, whole and once, when the chat is opened again", async () => {
    await person.sees(mia, "The thread is done.");
    const openedAgain = await person.opensAPretendPage();
    expect(textsOf(openedAgain.shows(mia)).filter((text) => /Where is the owl|In the oak/.test(text))).toEqual(["user: Where is the owl?", "bot: In the oak."]);
    expect(textsOf(await person.chatWith(thread)).filter((text) => text.startsWith("bot: "))).toEqual(["bot: The owl sleeps in the old oak all day. At night it hunts. Then it sleeps again."]);
  });
});

mappedTest("T-A6", ["A5.3"], async (step) => {
  const { person } = tako;
  const isWorking = Promise.withResolvers<void>(), wordsAreSentNow = Promise.withResolvers<void>();
  let heardInThisWork = "";
  const mia = await person.makesBot("Mia", {
    "Water the garden": async (turn) => {
      isWorking.resolve();
      await wordsAreSentNow.promise;
      await turn.uses("list_bots", {});
      heardInThisWork = turn.heard;
      return "The garden is watered.";
    },
    "Tomatoes too": async () => "The tomatoes came later.",
    "Thank you": async () => "Any time.",
  });
  const page = await person.opensAPretendPage();
  const wordsOfThePerson = async () => (await person.chatWith(mia)).filter(({ role, kind }) => role === "user" && kind === "text").map(({ text }) => text);

  await step("Words that are to wait stand in the queue, and not yet in the chat", async () => {
    await person.writes(mia, "Water the garden");
    await withinTimeLeft("the bot works", isWorking.promise);
    await page.sends(mia, "Roses first", randomUUID(), "queue");
    await page.sends(mia, "Tomatoes too", randomUUID(), "queue");
    expect((await person.seesWaiting(mia)).map(({ text }) => text)).toEqual(["Roses first", "Tomatoes too"]);
    expect(await wordsOfThePerson()).toEqual(["Water the garden"]);
  });
  await step("Send now gives all of them to the bot in the work it is doing, in the order typed", async () => {
    const [first] = await person.seesWaiting(mia);
    await person.asks("POST", `/api/bots/${mia.id}/queue/${first!.queueId}/steer`, { threadId: mia.threadId });
    wordsAreSentNow.resolve();
    await person.sees(mia, "The garden is watered.");
    expect(heardInThisWork).toMatch(/Roses first[^]*Tomatoes too/);
  });
  await step("Each stands in the chat once, and nothing waits or is answered a second time", async () => {
    expect(await person.seesWaiting(mia)).toEqual([]);
    await person.writes(mia, "Thank you");
    await person.sees(mia, "Any time.");
    expect(await wordsOfThePerson()).toEqual(["Water the garden", "Roses first", "Tomatoes too", "Thank you"]);
    expect(await person.hasHeard(mia, "The tomatoes came later.")).toEqual([]);
  });
});

mappedTest("T-A6", ["A5.2"], async (step) => {
  const { person } = tako, tidying = new GetsStuck("the tidying"), heard: string[] = [];
  const buys = async (turn: { heard: string }) => { heard.push(turn.heard); return "Bought."; };
  const mia = await person.makesBot("Mia", {
    "Tidy the desk": async () => { await tidying.theFirstTime(); return "The desk is tidy."; },
    "Buy nails": buys,
    "Buy glue": buys,
    "Buy rope": buys,
    "Buy paint": buys,
    "Thank you": async () => "Any time.",
  });
  const page = await person.opensAPretendPage();
  await person.writes(mia, "Tidy the desk");
  await tidying.isInTheMiddle();
  for (const words of ["Buy rope", "Buy nails", "Buy paint"]) await page.sends(mia, words, randomUUID(), "queue");
  const [rope, , paint] = await person.seesWaiting(mia);
  await person.takesBack(mia, rope!);
  await person.takesBack(mia, paint!);
  await page.sends(mia, "Buy glue", randomUUID(), "queue");

  await step("One waiting message is taken back and one is written anew: also after a restart only the two that are left are done, in order, each once", async () => {
    await tako.isSwitchedOffAndOn();
    await person.sees(mia, "Bought.");
    await person.writes(mia, "Thank you");
    await person.seesTheEndOfTheTurn(mia, "Any time.");
    expect(heard.join("\n").match(/Buy \w+/g)).toEqual(["Buy nails", "Buy glue"]);
    expect((await person.chatWith(mia)).filter(({ role, text }) => role === "user" && text?.startsWith("Buy")).map(({ text }) => text)).toEqual(["Buy nails", "Buy glue"]);
  });
});
