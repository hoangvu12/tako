import { randomUUID } from "node:crypto";
import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });

mappedTest("T-B6", ["B5.2"], async (step) => {
  const { person, store } = tako;
  const mia = await person.makesBot("Mia", { "Good morning": async () => "Good morning to you." });
  await person.writes(mia, "Good morning");
  await person.seesTheEndOfTheTurn(mia, "Good morning to you.");
  const oldChat = (await person.opensAPretendPage()).shows(mia);

  await store.whileTheDiskIsFull(async () => {
    await step("A message that could not be saved is not shown as sent", async () => {
      expect(await person.isRefused("POST", `/api/bots/${mia.id}/messages`, { threadId: mia.threadId, text: "Buy milk", sendId: randomUUID() })).toContain("The disk is full, so this could not be saved.");
      expect((await person.chatWith(mia)).map(({ text }) => text)).not.toContain("Buy milk");
    });
    await step("The old chats still open", async () => {
      expect((await person.opensAPretendPage()).shows(mia)).toEqual(oldChat);
    });
  });
});

mappedTest("T-B6", ["B5.1"], async (step) => {
  const { person, store } = tako;
  const FILLS_A_PAGE = 1_500;
  const about = (animal: string) => `The ${animal} is in the wood. `.padEnd(FILLS_A_PAGE, `${animal}.`);
  const animals = ["fox", "owl", "hare"];
  const ben = await person.makesBot("Ben", { ...Object.fromEntries(animals.map((animal) => [`Where is the ${animal}`, async () => about(animal)])), "Still there": async () => "Yes, I am." });
  for (const animal of animals) {
    await person.writes(ben, `Where is the ${animal}?`);
    await person.seesTheEndOfTheTurn(ben, about(animal));
  }

  await step("The store of messages is damaged on the disk: Tako still starts, and a bot answers", async () => {
    await tako.isSwitchedOffAndOn(() => store.isDamagedWhereItSays(about("owl")));
    await person.writes(ben, "Still there?");
    await person.sees(ben, "Yes, I am.");
  });
  await step("The damaged file is kept", async () => {
    expect(store.filesKeptAside()).toHaveLength(1);
  });
  await step("What can be read is still in the chats", async () => {
    const shown = (await person.opensAPretendPage()).shows(ben).map(({ text }) => text);
    expect(shown).toContain(about("hare"));
    expect(shown).toContain(about("fox"));
  });
  await step("The person is told", async () => {
    const { notifications } = await person.asks<{ notifications: { title: string }[] }>("GET", "/api/notifications");
    expect(notifications.map(({ title }) => title)).toContain("Your chats were repaired");
  });
});

mappedTest("T-B6", ["B5.3"], async (step) => {
  const { person, store } = tako;
  const zoe = await person.makesBot("Zoe", { "Where is the seal": async () => "The seal is on the ice.", "Where is the crab": async () => "The crab is in the sand." });
  await person.writes(zoe, "Where is the seal?");
  await person.seesTheEndOfTheTurn(zoe, "The seal is on the ice.");
  await person.writes(zoe, "Where is the crab?");
  await person.seesTheEndOfTheTurn(zoe, "The crab is in the sand.");
  const shown = async () => (await person.opensAPretendPage()).shows(zoe).map(({ text }) => text);

  await step("A few letters of one message are damaged on the disk: Tako still starts, and the other messages are shown", async () => {
    await tako.isSwitchedOffAndOn(() => store.losesAFewLettersOf("seal is on"));
    expect(await shown()).toContain("The crab is in the sand.");
    expect(await shown()).toContain("Where is the seal?");
  });
  await step("The end of the file is missing: the messages before it are shown", async () => {
    await tako.isSwitchedOffAndOn(() => store.losesItsEnd());
    expect(await shown()).toContain("Where is the seal?");
  });
});
