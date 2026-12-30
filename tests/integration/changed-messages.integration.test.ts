import { randomUUID } from "node:crypto";
import { expect } from "vite-plus/test";
import type { WireBot, WireMessage } from "../../packages/shared/wire.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";
import { withinTimeLeft } from "../base/time-left.ts";

const tako = takoForThisFile({ permissionMode: "full" });
const textsOf = (messages: WireMessage[]) => messages.filter(({ kind }) => kind === "text").map(({ role, text }) => `${role}: ${text}`);

async function changes(bot: WireBot, words: string, how: "edit" | "truncate", text?: string): Promise<{ method: string; address: string; body: unknown }> {
  const { id } = (await tako.person.chatWith(bot)).find((message) => message.role === "user" && message.text?.startsWith(words))!;
  return { method: "POST", address: `/api/bots/${bot.id}/messages/${id}/${how}`, body: { threadId: bot.threadId, ...(text ? { text, sendId: randomUUID() } : {}) } };
}

for (const ai of ["web", "program"] as const) {
  mappedTest("T-A11", ["A8.1"], async (step) => {
    const { person } = tako;
    let knows = "";
    const mia = await person.makesBot("Mia", {
      "called Bartholomew": async () => "Bartholomew is a long name.",
      "How old is he": async () => "Bartholomew is three.",
      "called Felix": async (turn) => { knows = turn.knows; return "Felix is a fine name."; },
      "Does he bite": async (turn) => { knows = turn.knows; return "Only a little."; },
    }, ai);
    await person.writes(mia, "My cat is called Bartholomew");
    await person.sees(mia, "Bartholomew is a long name.");
    await person.writes(mia, "How old is he?");
    await person.seesTheEndOfTheTurn(mia, "Bartholomew is three.");

    await step("The bot answers the new words, and the old ones and all that followed them are gone from the chat", async () => {
      const { method, address, body } = await changes(mia, "My cat is called Bartholomew", "edit", "My cat is called Felix");
      await person.asks(method, address, body);
      await person.seesTheEndOfTheTurn(mia, "Felix is a fine name.");
      expect(textsOf((await person.opensAPretendPage()).shows(mia)).slice(1)).toEqual(["user: My cat is called Felix", "bot: Felix is a fine name."]);
    });
    await step("It is given none of the old words, neither for this answer nor for the next", async () => {
      expect(knows).not.toContain("Bartholomew");
      await person.writes(mia, "Does he bite?");
      await person.sees(mia, "Only a little.");
      expect(knows).toContain("My cat is called Felix");
      expect(knows).not.toContain("Bartholomew");
    });
  }, `AI: ${ai}`);
}

mappedTest("T-A12", ["A8.2"], async (step) => {
  const { person } = tako;
  let knows = "";
  const ben = await person.makesBot("Ben", {
    "How long does the bread bake": async () => "One hour.",
    "And the cake": async () => "Half an hour.",
    "Anything else": async (turn) => { knows = turn.knows; return "Nothing else."; },
  }, "program");
  const library = async () => (await person.asks<{ things: { name?: string }[] }>("GET", `/api/bots/${ben.id}/sent`)).things.map(({ name }) => name);
  const shows = async () => textsOf((await person.opensAPretendPage()).shows(ben)).slice(1).map((text) => text.split("\n")[0]);
  const recipe = async (name: string, words: string) => (await person.uploads(name, "text/plain", Buffer.from(words))).line;
  await person.writes(ben, `How long does the bread bake?\n${await recipe("bread.txt", "Rye and water.")}`);
  await person.sees(ben, "One hour.");
  await person.writes(ben, `And the cake?\n${await recipe("cake.txt", "Lemons and sugar.")}`);
  await person.seesTheEndOfTheTurn(ben, "Half an hour.");
  expect(await library()).toEqual(["cake.txt", "bread.txt"]);

  const whatStays = ["user: How long does the bread bake?", "bot: One hour."];
  await step("Deleted from here down, the messages are gone from the chat", async () => {
    const { method, address, body } = await changes(ben, "And the cake?", "truncate");
    await person.asks(method, address, body);
    expect(await shows()).toEqual(whatStays);
  });
  await step("After a restart they are still gone", async () => {
    await tako.isSwitchedOffAndOn();
    expect(await shows()).toEqual(whatStays);
  });
  await step("What was sent in them is gone from the bot's Library, and what was sent before stays", async () => {
    expect(await library()).toEqual(["bread.txt"]);
  });
  await step("The bot is not given them any more", async () => {
    await person.writes(ben, "Anything else?");
    await person.sees(ben, "Nothing else.");
    expect(knows).toContain("Rye and water.");
    expect(knows).not.toMatch(/cake|Lemons/);
  });
});

mappedTest("T-A12", ["A8.3"], async (step) => {
  const { person, store } = tako;
  const isWorking = Promise.withResolvers<void>(), mayEnd = Promise.withResolvers<void>();
  const ada = await person.makesBot("Ada", {
    "Where is the owl": async () => "In the oak.",
    "Water the garden": async () => { isWorking.resolve(); await mayEnd.promise; return "Watered."; },
  });
  await person.writes(ada, "Where is the owl?");
  await person.seesTheEndOfTheTurn(ada, "In the oak.");
  const page = await person.opensAPretendPage();
  const { method, address, body } = await changes(ada, "Where is the owl?", "edit", "Where is the fox?");
  const oldAnswerStands = async () => {
    for (const one of [page, await person.opensAPretendPage()]) expect(textsOf(one.shows(ada)).slice(1, 3)).toEqual(["user: Where is the owl?", "bot: In the oak."]);
  };

  await step("An edit that a full disk refuses leaves the old message and its answer as they were", async () => {
    await store.whileTheDiskIsFull(async () => {
      expect(await person.isRefused(method, address, body)).toContain("The disk is full, so this could not be saved.");
    });
    await oldAnswerStands();
  });
  await step("So does an edit that is refused because the bot is at work", async () => {
    await person.writes(ada, "Water the garden");
    await withinTimeLeft("the bot works", isWorking.promise);
    expect(await person.isRefused(method, address, body)).toContain("stop it before editing");
    mayEnd.resolve();
    await person.seesTheEndOfTheTurn(ada, "Watered.");
    await oldAnswerStands();
  });
});
