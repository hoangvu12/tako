import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { lastReleaseForThisFile } from "../base/last-release.ts";
import { mappedTest } from "../base/mapped-test.ts";
import type { Answers, Turn } from "../base/pretend-ai.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const PASSWORD = "harbour-Violin-38-tram", WEATHER_KEY = "barometer-Lantern-52-moss", AI_KEY = "sk-pretend-of-their-own";

const lengthOf = async (turn: Turn, wanted: Record<string, string>) => {
  const [placeholder] = /⟦tako:[^⟧]+⟧/.exec(await turn.uses("use_secret", wanted)) ?? [];
  return await turn.uses("run_command", { command: `VALUE="${placeholder}" tako-secret node -e 'console.log("letters:", process.env.VALUE.length)'` });
};

const garden = new PretendService("garden", { water_bed: "changes" });
const lengths: string[] = [];
const answers: Answers = {
  "Good morning": async ({ signedInAs }) => `Good morning from ${signedInAs}.`,
  "Use the Vault": async (turn) => {
    lengths.push(...await Promise.all([lengthOf(turn, { name: "bank.localhost", field: "password" }), lengthOf(turn, { name: "Weather key" })]));
    return "Both work.";
  },
  "Water the roses": async (turn) => {
    await turn.uses("water_bed", { plant: "roses" });
    return "They got water.";
  },
};
let mia: WireBot, leo: WireBot, before: unknown;
const tako = takoForThisFile({ permissionMode: "full", startsAs: lastReleaseForThisFile() }, async ({ person, webAi }) => {
  mia = await person.makesBot("Mia", answers, await tako.hasAClaudeAccount("work"));
  leo = await person.makesBot("Leo", answers, await person.connectsTheirOwnAi(webAi.address, AI_KEY));
  await Promise.all(([[mia, "work"], [leo, "the web AI"]] as const).map(async ([bot, ai]) => {
    await person.writes(bot, "Good morning");
    await person.seesTheEndOfTheTurn(bot, `Good morning from ${ai}.`);
  }));
  await person.asks("PATCH", "/api/config", { profile: { name: "Ada", aboutMe: "I live in Porto." }, language: "de" });
  await person.savesLogin("bank.localhost", "ada", PASSWORD, [mia]);
  await person.savesKey("Weather key", WEATHER_KEY, [mia]);
  await person.choosesMode("auto");
  await person.addsRule("askFirst", 'Watering the "roses"');
  await person.makesRoutine(mia, "news", "Good morning", { day: "8:00", timeZone: "UTC" });
  before = await everything();
});
const everything = async () => {
  const { person } = tako;
  const [{ bots }, config, { routines }, { logins }, { secrets }] = await Promise.all([
    person.asks<{ bots: WireBot[] }>("GET", "/api/bots"),
    person.asks<{ profile: unknown; permissions: unknown; language: unknown }>("GET", "/api/config"),
    person.asks<{ routines: { name: string; enabled: boolean }[] }>("GET", "/api/routines"),
    person.asks<{ logins: { site: string }[] }>("GET", "/api/logins"),
    person.asks<{ secrets: { label: string }[] }>("GET", "/api/saved-secrets"),
  ]);
  return {
    bots: await Promise.all(bots.map(async (bot) => ({ name: bot.name, model: bot.modelSelection, chat: (await person.chatWith(bot)).map(({ id, role, text }) => ({ id, role, text })) }))),
    profile: config.profile, permissions: config.permissions, language: config.language,
    routines: routines.map(({ name, enabled }) => ({ name, enabled })), logins: logins.map(({ site }) => site), secrets: secrets.map(({ label }) => label),
  };
};

mappedTest("T-S1", ["S1.1"], async (step) => {
  const { person, webAi, checkingAi } = tako;
  await person.adds(garden);
  await tako.isUpdated();

  await step("Every chat, bot and setting is there", async () => {
    expect(await everything()).toEqual(before);
  });

  await step("The bots still work with their sign-ins to the AIs", async () => {
    webAi.keysUsed.length = 0;
    await Promise.all([person.writes(mia, "Good morning"), person.writes(leo, "Good morning")]);
    await person.sees(mia, "Good morning from work.", 2);
    await person.sees(leo, "Good morning from the web AI.", 2);
    expect(new Set(webAi.keysUsed)).toEqual(new Set([AI_KEY]));
  });

  await step("The permission rules still count", async () => {
    checkingAi.fromNowOn("goes by the rules and the person's words");
    await person.writes(leo, "Water the roses");
    const card = await person.isAskedOnACard(leo);
    expect(garden.got).toEqual([]);
    await person.saysYes(leo, card);
    await person.sees(leo, "They got water.");
  });

  await step("A bot can still use what is in the Vault", async () => {
    await person.choosesMode("full");
    await person.writes(mia, "Use the Vault");
    await person.sees(mia, "Both work.");
    expect(lengths).toEqual([expect.stringContaining(`letters: ${PASSWORD.length}`), expect.stringContaining(`letters: ${WEATHER_KEY.length}`)]);
  });
});
