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
  const ben = await person.makesBot("Ben", { "Where is the owl": async () => "The owl is in the oak.", "Still there": async () => "Yes, I am." });
  await person.writes(ben, "Where is the owl?");
  await person.seesTheEndOfTheTurn(ben, "The owl is in the oak.");

  await step("The store of messages is damaged on the disk: Tako still starts, and a bot answers", async () => {
    await tako.isSwitchedOffAndOn(() => store.isDamagedWhereItSays("The owl is in the oak."));
    await person.writes(ben, "Still there?");
    await person.sees(ben, "Yes, I am.");
  });
  await step("The damaged file is kept", async () => {
    expect(store.filesKeptAside()).toHaveLength(1);
  });
  await step("The person is told", async () => {
    const { notifications } = await person.asks<{ notifications: { title: string }[] }>("GET", "/api/notifications");
    expect(notifications.map(({ title }) => title)).toContain("Your chats were repaired");
  });
});
