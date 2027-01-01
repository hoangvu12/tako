import { randomBytes, randomUUID } from "node:crypto";
import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });
const picture = Buffer.from("R0lGODlhAQABAIAAAP8AAP///yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==", "base64");
const letter = Buffer.from("The key lies under the blue flower pot.\n");

mappedTest("T-A3", ["A2.1"], async (step) => {
  const { person } = tako;
  let knows = "";
  const mia = await person.makesBot("Mia", { "Where is the key": async (turn) => { knows = turn.knows; return "Under the flower pot."; } });
  const cat = await person.uploads("cat.gif", "image/gif", picture);
  const note = await person.uploads("note.txt", "text/plain", letter);

  await step("The bot gets the picture itself and the words of the document", async () => {
    await person.writes(mia, `Where is the key?\n${cat.line}\n${note.line}`);
    await person.sees(mia, "Under the flower pot.");
    expect(knows).toContain(picture.toString("base64"));
    expect(knows).toContain(letter.toString().trim());
  });
  await step("Both open again from the chat, byte for byte", async () => {
    const message = (await person.chatWith(mia)).find(({ text }) => text?.startsWith("Where is the key?"))!;
    expect(await person.opensAFileOf(mia, message, cat.path)).toEqual(picture);
    expect(await person.opensAFileOf(mia, message, note.path)).toEqual(letter);
  });
});

mappedTest("T-A3", ["A2.2"], async (step) => {
  const { person } = tako;
  const usedBytes = async () => (await person.asks<{ usedBytes: number }>("GET", "/api/attachment-storage")).usedBytes;
  const before = await usedBytes();
  const file = Buffer.from(randomBytes(2_500).toString("hex"));

  await step("A damaged picture is refused with words that say so, and nothing of it is kept", async () => {
    await expect(person.uploads("cat.gif", "image/gif", file)).rejects.toThrow("The picture arrived damaged");
    expect(await usedBytes()).toBe(before);
  });
  await step("A file that is sent again after a failure lands once", async () => {
    const uploadId = randomUUID();
    const once = await person.uploads("walk.txt", "text/plain", file, uploadId);
    const again = await person.uploads("walk.txt", "text/plain", file, uploadId);
    expect(again.path).toBe(once.path);
    expect(await usedBytes()).toBe(before + file.byteLength);
  });
});

mappedTest("T-A20", ["A14.1"], async (step) => {
  const { person } = tako, answers = { "Keep this": async () => "Kept." };
  const ida = await person.makesBot("Ida", answers), ole = await person.makesBot("Ole", answers);
  const mine = await person.uploads("mine.txt", "text/plain", letter), other = await person.uploads("other.txt", "text/plain", Buffer.from("The other letter."));
  const sends = async (bot: typeof ida, line: string) => {
    await person.writes(bot, `Keep this\n${line}`);
    await person.seesTheEndOfTheTurn(bot, "Kept.");
    return (await person.chatWith(bot)).find(({ text }) => text?.startsWith("Keep this"))!;
  };
  const message = await sends(ida, mine.line);
  const elsewhere = await sends(ole, other.line);

  await step("From a message only the file that it shares opens: not one of another chat, nor a path that somebody made up", async () => {
    expect(await person.opensAFileOf(ida, message, mine.path)).toEqual(letter);
    expect(await person.opensAFileOf(ole, elsewhere, other.path)).toEqual(Buffer.from("The other letter."));
    for (const path of [other.path, "/etc/hosts", `${mine.path}/../../config.json`]) expect(await person.isRefusedAFileOf(ida, message, path)).toContain("was answered with 403");
  });
});
