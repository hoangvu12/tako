import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const answers = { "Good morning": async () => "Good morning, Ada.", "Good night": async () => "Sleep well, Ada." };

let before: unknown, inTheBackup: unknown;
const tako = takoForThisFile({ permissionMode: "full" }, async ({ person }) => {
  const noa = await person.makesBot("Noa", answers);
  await person.writes(noa, "Good morning");
  await person.seesTheEndOfTheTurn(noa, "Good morning, Ada.");
  inTheBackup = await botsAndChats();
  const backup = await person.makesABackup("a long pretend password");
  await person.makesBot("Lea", answers);
  await person.writes(noa, "Good night");
  await person.seesTheEndOfTheTurn(noa, "Sleep well, Ada.");
  before = await botsAndChats();
  await person.bringsBack(backup);
});
const botsAndChats = async () => {
  const { person } = tako;
  const { bots } = await person.asks<{ bots: WireBot[] }>("GET", "/api/bots");
  return await Promise.all(bots.map(async (bot) => ({ name: bot.name, chat: (await person.chatWith(bot)).map(({ text }) => text) })));
};

mappedTest("T-S3", ["S2.2-power-cut"], async (step) => {
  await step("After a power cut in the middle there is one complete version, the old one or the new one", async () => {
    await tako.isKilledWhileItBringsTheBackupBack();
    expect([before, inTheBackup]).toContainEqual(await botsAndChats());
  });
});
