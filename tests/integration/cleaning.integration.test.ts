import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { CAN_GO, HAS_TO_STAY } from "../base/leftovers.ts";
import { mappedTest } from "../base/mapped-test.ts";
import type { Answers } from "../base/pretend-ai.ts";
import { takoForThisFile } from "../base/tako.ts";

const PICTURE = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
const tako = takoForThisFile({ permissionMode: "full", disk: "nearly full" });

mappedTest("T-S6", ["S4.1"], async (step) => {
  const { person } = tako;
  const answers: Answers = {
    "Write your notes": async (turn) => {
      await turn.uses("run_command", { command: `echo "the notes of the garden" > notes.txt` });
      return "They are in my folder.";
    },
    "Look at my cat": async () => "What a lovely cat.",
    "Good morning": async () => "Good morning, Ada.",
  };
  const [mia, leo] = await Promise.all(["Mia", "Leo"].map((name) => person.makesBot(name, answers))) as [WireBot, WireBot];
  const chatsWithWorkFiles = async () => (await person.asks<{ bots: { name: string; chats: { chatId: string }[] }[] }>("GET", "/api/storage/bot-files")).bots.filter(({ chats }) => chats.length > 0);
  const everythingElse = async () => ({
    chats: await Promise.all([mia, leo].map(async (bot) => (await person.chatWith(bot)).map(({ id, text }) => ({ id, text })))),
    picture: await person.pictureIn(mia),
    facts: (await person.asks<{ facts: { text: string }[] }>("GET", `/api/bots/${mia.id}/library`)).facts.map(({ text }) => text),
    logins: (await person.asks<{ logins: { site: string }[] }>("GET", "/api/logins")).logins.map(({ site }) => site),
  });
  for (const bot of [mia, leo]) {
    await person.writes(bot, "Write your notes");
    await person.seesTheEndOfTheTurn(bot, "They are in my folder.");
  }
  await person.sendsAPicture(mia, PICTURE, "Look at my cat");
  await person.seesTheEndOfTheTurn(mia, "What a lovely cat.");
  await person.asks("POST", `/api/bots/${mia.id}/library/facts`, { type: "behavior", fact: "Tea is at five." });
  await person.savesLogin("bank.localhost", "ada", "harbour-Violin-38-tram", [mia]);
  const before = await everythingElse();

  await step("Cleaned by hand, only the work files of the chosen chat go", async () => {
    const itsFolder = (await chatsWithWorkFiles()).find(({ name }) => name === "Mia")!.chats[0]!;
    await person.asks("DELETE", `/api/storage/bot-files/${mia.id}/${itsFolder.chatId}`);
    expect((await chatsWithWorkFiles()).map(({ name }) => name)).toEqual(["Leo"]);
    expect(await everythingElse()).toEqual(before);
  });

  await step("Cleaned by itself, only caches and old temporary files go", async () => {
    await tako.cleansUpByItself();
    expect(await tako.placesWith(CAN_GO)).toEqual([]);
    expect(await tako.placesWith(HAS_TO_STAY)).toHaveLength(3);
    expect((await chatsWithWorkFiles()).map(({ name }) => name)).toEqual(["Leo"]);
    expect(await everythingElse()).toEqual(before);
    await person.writes(mia, "Good morning");
    await person.sees(mia, "Good morning, Ada.");
  });
});
