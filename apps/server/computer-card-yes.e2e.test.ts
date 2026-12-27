import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import type { OptionCardData, WireBot, WireMessage } from "../../packages/shared/wire.ts";
import { startFakeDiscord } from "./testing/fake-discord.ts";
import { startFakeTelegram } from "./testing/fake-telegram.ts";
import type { LinkedServer } from "./testing/linked-servers.ts";
import { launchScriptedBots, soon, type ScriptedBot, type ScriptedBots } from "./testing/scripted-bots.ts";
import { signInAsPerson } from "./testing/your-computer.ts";

const TELEGRAM_TOKEN = "7000001:AAH" + "x".repeat(32);
const DISCORD_TOKEN = `${"M".repeat(26)}.Gabcde.${"z".repeat(38)}`;
const DISCORD_CHAT = "301";
const ON_TELEGRAM = { id: 501, first_name: "Sid" };
const ON_DISCORD = { id: "111111111111111111", username: "sid" };

type Headers = Record<string, string>;
type CardMessage = WireMessage & { card: OptionCardData };
type Say = (words: string) => Promise<unknown>;
type Answer = (card: CardMessage) => Promise<unknown>;

const A_BOTS_SHELL: Headers = {};
let telegram: Awaited<ReturnType<typeof startFakeTelegram>>;
let discord: Awaited<ReturnType<typeof startFakeDiscord>>;
let bots: ScriptedBots;
let home: LinkedServer;
let desk: LinkedServer;
let person: Headers;

async function request(as: Headers, method: string, path: string, body?: object): Promise<{ status: number; body: any }> {
  const response = await fetch(`${home.url}/api/${path}`, { method, headers: { "content-type": "application/json", ...as }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, body: await response.json() };
}
const react = (as: Headers, bot: ScriptedBot, { id }: CardMessage, emoji: "👍" | "👎") => request(as, "POST", `threads/${bot.threadId}/messages/${id}/reactions`, { emoji, on: true });

const cardsOf = async (bot: ScriptedBot) => (await bots.messages(home, bot.threadId)).filter((message): message is CardMessage => Boolean(message.card?.requestId));
const openCards = async (bot: ScriptedBot) => (await cardsOf(bot)).filter(({ card }) => !card.answered && !card.dismissed);
async function openCard(bot: ScriptedBot): Promise<CardMessage> {
  await soon(async () => (await openCards(bot)).length).toEqual(1);
  return (await openCards(bot))[0]!;
}

const everyBot = async () => (await request(person, "GET", "bots?messages=0")).body.bots as WireBot[];
const useComputer = async (bot: ScriptedBot) => (await everyBot()).find(({ id }) => id === bot.id)!.computer ?? "all";
const set = async (bot: ScriptedBot, computer: "off" | null) => expect((await request(person, "PATCH", `bots/${bot.id}`, { computer })).status).toBe(200);
function clicks(): number {
  const file = join(`${desk.dataDir}-home`, ".agent-desktop", "asked.jsonl");
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((line) => line.includes('"desktop_click"')).length : 0;
}

let asked = 0;
async function cardFor(bot: ScriptedBot, steps: object[], say: Say = (words) => bots.say(bot, words)): Promise<CardMessage> {
  const words = `please do job number ${asked += 1}.`;
  bots.script(bot, { key: words, match: [words], steps: steps.map((step) => ({ ...step, anyOutcome: true })), reply: "Finished." });
  await say(words);
  return openCard(bot);
}
const turnOnComputers = (bot: ScriptedBot) => [{ tool: "tako_action", arguments: { action: "bot.set-computer", input: { id: bot.id, computer: null } } }];
const CLICK_ON_THE_DESK = [
  { tool: "select_computer", arguments: { computer: "desktop-d" } },
  { server: "computer", tool: "desktop_act", arguments: { command: "click", ref_id: "@s1:e1" } },
];

async function newBot(name: string): Promise<ScriptedBot> {
  const bot = await bots.bot(home, name);
  bots.script(bot, { key: `${name} goes on`, match: ["The person let you use a computer"], reply: "Going on.", repeat: true });
  await bots.settled(bot);
  return bot;
}

async function settingAfter(bot: ScriptedBot, answer: Answer, say?: Say) {
  await set(bot, "off");
  await answer(await cardFor(bot, turnOnComputers(bot), say));
  await bots.settled(bot);
  return useComputer(bot);
}
async function clicksAfter(bot: ScriptedBot, answer: Answer, say?: Say) {
  await set(bot, null);
  const before = clicks();
  await answer(await cardFor(bot, CLICK_ON_THE_DESK, say));
  await bots.settled(bot);
  return clicks() - before;
}

beforeAll(async () => {
  [telegram, discord] = await Promise.all([startFakeTelegram({ token: TELEGRAM_TOKEN }), startFakeDiscord({ token: DISCORD_TOKEN })]);
  process.env.TAKO_VERIFY_HOME_OUTSIDE = "1";
  bots = await launchScriptedBots(["server-a", "desktop-d"], { env: {
    TAKO_SELF_HOSTED: "1", TAKO_TEST_DESKTOP_COMPUTER_USE: "1",
    TAKO_AGENT_DESKTOP_PATH: join(dirname(fileURLToPath(import.meta.url)), "testing", "fake-agent-desktop.ts"),
    TAKO_TELEGRAM_API_URL: telegram.origin, TAKO_TELEGRAM_POLL_SECONDS: "1", TAKO_DISCORD_API_URL: discord.origin,
  } });
  [home, desk] = bots.servers as [LinkedServer, LinkedServer];
  for (const { dataDir } of bots.servers) mkdirSync(`${dataDir}-home`, { recursive: true });
  person = await signInAsPerson(home.url);
}, 120_000);
afterAll(async () => {
  await bots?.close();
  await Promise.all([telegram?.close(), discord?.close()]);
  delete process.env.TAKO_VERIFY_HOME_OUTSIDE;
}, 60_000);

describe("a card that asks to use a computer, and one that changes Use computer", { timeout: 90_000 }, () => {
  it("take a 👍 as yes and a 👎 as no, and the bot goes on", async () => {
    const bot = await newBot("Reacted to");
    const says = (emoji: "👍" | "👎"): Answer => async (card) => expect((await react(person, bot, card, emoji)).body).toMatchObject({ delivery: "answered" });

    expect(await settingAfter(bot, says("👎"))).toBe("off");
    expect(await settingAfter(bot, says("👍"))).toBe("all");
    expect(await clicksAfter(bot, says("👎"))).toBe(0);
    expect(await clicksAfter(bot, says("👍"))).toBe(1);
  });

  it("take the owner's button or 👍 in Telegram", async () => {
    const bot = await newBot("On Telegram");
    const { body } = await request(person, "PUT", `bots/${bot.id}/messengers/telegram`, { token: TELEGRAM_TOKEN });
    telegram.message({ from: ON_TELEGRAM, text: `/start ${body.pairCode}`, entities: [{ type: "bot_command", offset: 0, length: 6 }] });
    await soon(() => telegram.sent().length).toEqual(1);
    const offers = () => telegram.sent().filter(({ params }) => params.reply_markup);
    let seen = 0;
    const offered = async () => {
      await soon(() => offers().length).toEqual(seen + 1);
      const { messageId, params } = offers()[seen++]!;
      return { messageId: messageId!, buttons: (params.reply_markup as { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> }).inline_keyboard.flat() };
    };
    const say: Say = async (words) => telegram.message({ from: ON_TELEGRAM, text: words });
    const press = (label: string): Answer => async () => {
      const { messageId, buttons } = await offered();
      telegram.press({ from: ON_TELEGRAM, chatId: ON_TELEGRAM.id, messageId, data: buttons.find(({ text }) => text === label)!.callback_data });
      await soon(async () => (await openCards(bot)).length).toEqual(0);
    };
    const thumbsUp: Answer = async () => {
      telegram.react({ from: ON_TELEGRAM, chatId: ON_TELEGRAM.id, messageId: (await offered()).messageId, emoji: "👍" });
      await soon(async () => (await openCards(bot)).length).toEqual(0);
    };

    expect(await settingAfter(bot, press("Deny"), say)).toBe("off");
    expect(await settingAfter(bot, press("Allow"), say)).toBe("all");
    expect(await settingAfter(bot, thumbsUp, say)).toBe("all");
    expect(await clicksAfter(bot, thumbsUp, say)).toBe(1);
  });

  it("take the owner's button in Discord", async () => {
    const bot = await newBot("On Discord");
    const { body } = await request(person, "PUT", `bots/${bot.id}/messengers/discord`, { token: DISCORD_TOKEN });
    await soon(() => discord.connected()).toEqual(true);
    await soon(async () => (await request(person, "GET", `bots/${bot.id}/messengers/discord`)).body.state).toEqual("online");
    const say: Say = async (words) => discord.message({ author: ON_DISCORD, channelId: DISCORD_CHAT, content: words });
    await say(body.pairCode);
    await soon(() => discord.posted().length).toEqual(1);
    const buttons = () => discord.posted().flatMap((call) => (call.body.components as Array<{ components: Array<{ label: string; custom_id: string }> }> | undefined ?? []).flatMap((row) => row.components)).filter(({ label }) => label === "Allow");
    let seen = 0;
    const allow: Answer = async () => {
      await soon(() => buttons().length).toEqual(seen + 1);
      discord.press({ user: ON_DISCORD, channelId: DISCORD_CHAT, messageId: "1", customId: buttons()[seen++]!.custom_id });
      await soon(async () => (await openCards(bot)).length).toEqual(0);
    };

    expect(await settingAfter(bot, allow, say)).toBe("all");
    expect(await clicksAfter(bot, allow, say)).toBe(1);
  });

  it("take no 👍 from a bot, through its shell or its app tool", async () => {
    const bot = await newBot("Asks"), other = await newBot("Helps along");
    for (const steps of [turnOnComputers(bot), CLICK_ON_THE_DESK]) {
      await set(bot, steps === CLICK_ON_THE_DESK ? null : "off");
      const card = await cardFor(bot, steps);
      expect(await react(A_BOTS_SHELL, bot, card, "👍")).toEqual({ status: 403, body: { error: "Only the person can let a bot use a computer." } });
      const key = `help along ${card.id}`;
      bots.script(other, { key, match: [key], steps: [{ tool: "tako_action", arguments: { action: "msg.react", input: { id: bot.threadId, messageId: card.id, emoji: "👍", on: true } }, anyOutcome: true }], reply: "Tried." });
      await bots.say(other, key);
      await bots.settled(other);
      expect(bots.told(key).join()).toContain("never a bot's");
      expect(await openCards(bot)).toEqual([card]);
      await react(person, bot, card, "👎");
      await bots.settled(bot);
    }
  });
});

describe("a 👍 on any other card of the app's own", { timeout: 90_000 }, () => {
  beforeAll(() => bots.mode(home, "supervised"));
  afterAll(() => bots.mode(home, "full"));

  it.each<[string, (bot: ScriptedBot, other: ScriptedBot) => object]>([
    ["deleting a bot", (_bot, other) => ({ tool: "tako_action", arguments: { action: "bot.delete", input: { id: other.id } } })],
    ["starting a background job", () => ({ tool: "background_job", arguments: { action: "start", label: "Watch", command: `touch ${bots.gate("job-ran")}` } })],
    ["changing Use computer together with another setting", (bot) => ({ tool: "tako_action", arguments: { changes: [
      { action: "bot.set-computer", input: { id: bot.id, computer: null } }, { action: "bot.set-browser", input: { id: bot.id, browser: false } },
    ] } })],
  ])("allows nothing: %s", async (what, step) => {
    const bot = await newBot(`Asks about ${what}`), other = await newBot(`Stays through ${what}`);
    await set(bot, "off");
    const { id } = await cardFor(bot, [step(bot, other)]);
    await react(person, bot, (await cardsOf(bot)).find((message) => message.id === id)!, "👍");
    expect((await cardsOf(bot)).find((message) => message.id === id)!.card.answered).not.toBe("allow");
    expect((await request(person, "POST", `bots/${bot.id}/interrupt`, { threadId: bot.threadId })).status).toBe(200);
    await bots.settled(bot);
    expect((await everyBot()).map((one) => one.id)).toContain(other.id);
    expect(existsSync(bots.gate("job-ran"))).toBe(false);
    expect(await useComputer(bot)).toBe("off");
  });
});
