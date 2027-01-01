import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { mappedTest } from "../base/mapped-test.ts";
import type { Person } from "../base/person.ts";
import type { Answers } from "../base/pretend-ai.ts";
import { takoForThisFile } from "../base/tako.ts";

const PASSWORD = "a long pretend password", OLD_KEY = "sk-pretend-of-the-old-computer", NEW_KEY = "sk-pretend-of-the-new-computer";
const PICTURE = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
const COMES_ALONG = ["profile", "language", "threads", "features", "browserProfiles"];
const answers: Answers = { "Look at my cat": async () => "What a lovely cat.", "Good morning": async () => "Good morning, Ada." };

type Settings = Record<string, unknown>;
const settingsOf = async (person: Person) => await person.asks<Settings>("GET", "/api/config");
const namesOf = async (person: Person) => (await person.asks<{ bots: WireBot[] }>("GET", "/api/bots")).bots.map(({ name }) => name).toSorted();
const factsOf = async (person: Person, bot: WireBot) => (await person.asks<{ facts: { text: string }[] }>("GET", `/api/bots/${bot.id}/library`)).facts.map(({ text }) => text);

let mia: WireBot, settingsHere: Settings;
const oldComputer = takoForThisFile({ permissionMode: "full" }), newComputer = takoForThisFile({ permissionMode: "full" }, async ({ person: here }) => {
  const { person: there } = oldComputer;
  mia = await there.makesBot("Mia", answers, await there.connectsTheirOwnAi(oldComputer.webAi.address, OLD_KEY));
  await there.asks("PATCH", "/api/config", { profile: { aboutMe: "I live in Porto." }, language: "de" });
  await there.choosesMode("supervised");
  await there.addsRule("askFirst", "Writing to my landlord");
  await there.sendsAPicture(mia, PICTURE, "Look at my cat");
  await there.seesTheEndOfTheTurn(mia, "What a lovely cat.");
  await there.asks("POST", `/api/bots/${mia.id}/library/facts`, { type: "behavior", fact: "Tea is at five." });
  await there.makesRoutine(mia, "news", "Good morning", { day: "8:00", timeZone: "UTC" });
  await there.asks("POST", "/api/webhooks", { name: "door", botId: mia.id, prompt: "Good morning" });
  await here.makesBot("Zoe", answers, await here.connectsTheirOwnAi(newComputer.webAi.address, NEW_KEY));
  settingsHere = await settingsOf(here);
});

mappedTest("T-S3", ["S2.2"], async (step) => {
  const { person } = newComputer;
  await person.makesBot("Noa", answers);
  const { file, password } = await person.makesABackup(PASSWORD);
  await person.makesBot("Lea", answers);
  const names = await namesOf(person);

  await step("A wrong password or a damaged file changes nothing", async () => {
    await expect(person.opensABackup({ file, password: "another long password" })).rejects.toThrow("400");
    const damaged = Buffer.from(file);
    damaged[Math.floor(file.length / 2)]! ^= 1;
    await expect(person.opensABackup({ file: damaged, password })).rejects.toThrow("400");
    await newComputer.isSwitchedOffAndOn();
    expect(await namesOf(person)).toEqual(names);
  });
});

mappedTest("T-S3", ["S2.1"], async (step) => {
  const { person: there } = oldComputer, { person: here } = newComputer;
  await here.bringsBack(await there.makesABackup(PASSWORD));
  await newComputer.isSwitchedOffAndOn();

  await step("Bots, chats, files and memory are the same", async () => {
    const chatOf = async (person: Person) => (await person.chatWith(mia)).map(({ id, text }) => ({ id, text: text?.replace(/path=".*attachments/, "") }));
    expect(await namesOf(here)).toEqual(await namesOf(there));
    expect(await chatOf(here)).toEqual(await chatOf(there));
    expect(await factsOf(here, mia)).toEqual(["Tea is at five."]);
    expect(await here.pictureIn(mia)).toEqual(PICTURE);
  });

  await step("Of the settings only about me, language, the settings of coding threads, the feature switches and the browser profiles come along", async () => {
    const now = await settingsOf(here), settingsThere = await settingsOf(there);
    const from = (settings: Settings, comesAlong: boolean) => Object.fromEntries(Object.entries(settings).filter(([key]) => COMES_ALONG.includes(key) === comesAlong));
    expect(from(now, true)).toEqual(from(settingsThere, true));
    expect(from(now, false)).toEqual(from(settingsHere, false));
  });

  await step("Routines and web addresses are paused", async () => {
    expect(await here.asks("GET", "/api/routines")).toMatchObject({ routines: [{ name: "news", enabled: false }] });
    expect(await here.asks("GET", "/api/webhooks")).toMatchObject({ webhooks: [{ name: "door", enabled: false }] });
  });

  await step("The keys that were there stay and still go only to their own service, and none comes out of the backup", async () => {
    newComputer.webAi.keysUsed.length = 0;
    await here.writes(mia, "Good morning");
    await here.sees(mia, "Good morning, Ada.");
    expect(new Set(newComputer.webAi.keysUsed)).toEqual(new Set([NEW_KEY]));
    expect(await newComputer.placesWith(OLD_KEY)).toEqual([]);
  });

  await step("A copy of what was replaced is kept", async () => {
    const { safetyCopyPath } = await here.asks<{ safetyCopyPath: string }>("GET", "/api/workspace-backup/status");
    const folder = safetyCopyPath.slice(safetyCopyPath.indexOf(".backups"));
    expect(await newComputer.placesWith('"Zoe"')).toContainEqual(expect.stringContaining(folder));
  });
});
