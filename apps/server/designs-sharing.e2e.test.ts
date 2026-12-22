import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { DesignCardPayload } from "../../packages/shared/design/card.ts";
import type { Design, DesignSummary } from "../../packages/shared/design/design.ts";
import type { DesignChangedFrame } from "../../packages/shared/design/live.ts";
import { designPath, designsPath } from "../../packages/shared/design/routes.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";
import { openSse } from "./testing/sse.ts";

const POLL = { timeout: 60_000 };

let server: RestartableServer;
beforeAll(async () => { server = await launchRestartableServer({ scripted: true }); }, 90_000);
afterAll(() => server?.close());

type Step = { tool?: string; internal?: string; arguments: Record<string, unknown>; expectError?: boolean; capture?: Record<string, string> };
type Entry = { key: string; match: string[]; repeat?: boolean; steps?: Step[]; reply: string; readyFile?: string; gateFile?: string };
type Bot = { id: string; threadId: string };

async function api(method: string, path: string, body?: unknown, expected = 200): Promise<any> {
  const response = await fetch(server.url + path, {
    method, headers: { "content-type": "application/json", origin: server.url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const answer = await response.json();
  expect(response.status, `${method} ${path}: ${JSON.stringify(answer)}`).toBe(expected);
  return answer;
}

const newBot = async (name: string): Promise<Bot> => (await api("POST", "/api/bots", { name }, 201)).bot;
const script = (plans: Array<[Bot, Entry[]]>) => writeFileSync(server.planPath, JSON.stringify(Object.fromEntries(plans.map(([bot, entries]) => [bot.id, { script: entries }]))));
const say = (bot: Bot, text: string) => api("POST", `/api/bots/${bot.id}/messages`, { text, threadId: bot.threadId }, 202);
const turnOf = (bot: Bot, key: string): any => (existsSync(`${server.planPath}.evidence.jsonl`) ? readFileSync(`${server.planPath}.evidence.jsonl`, "utf8").trim().split("\n") : [])
  .map((line) => JSON.parse(line)).find((turn) => turn.botId === bot.id && turn.planKey === key);
const answers = (turn: any): string[] => turn.evidence.filter((entry: any) => entry.step).map((entry: any) => entry.response.result?.content[0].text ?? entry.response.error.message);
const turnEnded = async (bot: Bot, key: string): Promise<any> => {
  await expect.poll(() => Boolean(turnOf(bot, key)), POLL).toBe(true);
  await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).bots.find((one: any) => one.id === bot.id).tasks.find((task: any) => task.threadId === turnOf(bot, key).threadId).busy ?? false, POLL).toBe(false);
  return turnOf(bot, key);
};

const file = (name: string) => join(server.dataDir, name);
const held = (name: string) => ({ readyFile: file(`${name}.ready`), gateFile: file(`${name}.gate`) });
const holding = (name: string) => expect.poll(() => existsSync(file(`${name}.ready`)), POLL).toBe(true);
const letGo = (name: string) => writeFileSync(file(`${name}.gate`), "go");

const cards = async (threadId: string): Promise<Array<{ id: string; text: string; design: DesignCardPayload }>> =>
  (await api("GET", `/api/threads/${threadId}/messages`)).messages.filter((message: any) => message.kind === "design");
const states = async (bot: Bot) => (await cards(bot.threadId)).map(({ design }) => [design.name, design.revision, design.state]);
const designsOf = async (bot: Bot): Promise<DesignSummary[]> => (await api("GET", designsPath(bot.id))).designs;
const designOf = async (bot: Bot, name: string): Promise<Design> => api("GET", designPath(bot.id, (await designsOf(bot)).find((design) => design.name === name)!.id));
const texts = (design: Design) => Object.values(design.nodes).flatMap((node) => node.text ?? []).sort();

const draw = (args: Record<string, unknown>, more: Partial<Step> = {}): Step => ({ tool: "draw_design", arguments: args, ...more });
const FIND: Step = { tool: "read_design", arguments: {}, capture: { design: "(dsg_[0-9a-f]{8})" } };
const start = (title: string): Step => ({ tool: "start_thread", arguments: { title, message: `Do ${title}.` } });
const newDesign = (name: string) => draw({ name, code: `Insert("canvas", { type: "frame", name: "Home", width: 390 });` }, { capture: { design: "\\((dsg_[0-9a-f]{8})\\)" } });
const write = (text: string) => draw({ design: "{{design}}", code: `Insert(Get()[0].id, { type: "text", text: "${text}" });` });

it("keeps every block of a bot and two helpers that draw at once, on one card, with who drew each", async () => {
  const bot = await newBot("Ada");
  const slowly = (who: string, color: string) => ["1", "2", "3", "4"].map((nth) => draw({
    design: "{{design}}",
    code: `const until = Date.now() + 300; while (Date.now() < until); const [home] = Get(); Insert(home.id, { type: "text", text: "${who} ${nth}" }); Update(home.id, { background: "${color}" });`,
  }));
  const asTheChat: Step = { internal: "/api/internal/designs", arguments: { action: "draw", design: "{{design}}", code: `Delete(Get()[0].id);`, threadId: bot.threadId }, expectError: true };
  script([[bot, [
    { key: "job", match: ["Draw the shop."], steps: [newDesign("Shop app"), start("Cart"), start("Profile"), ...slowly("bot", "#ff0000")], reply: "Helpers are on it." },
    { key: "cart", match: ["Do Cart."], steps: [FIND, asTheChat, ...slowly("cart", "#00ff00")], reply: "The cart is drawn." },
    { key: "profile", match: ["Do Profile."], steps: [FIND, ...slowly("profile", "#0000ff")], reply: "The profile is drawn." },
    { key: "back", match: ["finished [thread id:"], repeat: true, reply: "All drawn." },
  ]]]);
  const live = await openSse(`${server.url}/api/events`);
  try {
    await say(bot, "Draw the shop.");
    await expect.poll(() => states(bot), POLL).toEqual([["Shop app", 13, "done"]]);
    const design = await designOf(bot, "Shop app");
    expect(design.revision).toBe(13);
    const everyText = ["bot", "cart", "profile"].flatMap((who) => ["1", "2", "3", "4"].map((nth) => `${who} ${nth}`));
    expect(texts(design)).toEqual(everyText);

    const blocks = live.frames.filter((frame): frame is DesignChangedFrame => frame.kind === "design.changed" && frame.botId === bot.id && Boolean(frame.change)).slice(1);
    const drawnFrom = blocks.map(({ by, change }) => [by!.threadId, Object.values(change!.nodes).find((node) => node?.text)!.text!.split(" ")[0]]);
    const threads: Record<string, string> = { bot: bot.threadId, cart: turnOf(bot, "cart").threadId, profile: turnOf(bot, "profile").threadId };
    expect(new Set(Object.values(threads)).size).toBe(3);
    for (const [threadId, who] of drawnFrom) expect(threadId).toBe(threads[who!]);
    const lastDrawer = drawnFrom.at(-1)![1]!;
    expect(design.nodes[design.screens[0]!]!.background).toBe({ bot: "#ff0000", cart: "#00ff00", profile: "#0000ff" }[lastDrawer]);
    for (const helper of [threads.cart!, threads.profile!]) expect(await cards(helper)).toEqual([]);
  } finally {
    live.close();
  }
}, 120_000);

it("keeps the card working while a helper of the job is, goes on with it when a result wakes the bot, and ends it after the last helper", async () => {
  const bot = await newBot("Bea");
  script([[bot, [
    { key: "job", match: ["Draw the shop."], steps: [newDesign("Shop app"), start("Cart"), start("Profile")], reply: "Helpers are on it." },
    { key: "cart", match: ["Do Cart."], steps: [FIND, write("cart")], ...held("bea-cart"), reply: "The cart is drawn." },
    { key: "profile", match: ["Do Profile."], ...held("bea-profile"), reply: "The profile needs nothing." },
    { key: "cart-back", match: ["#Cart finished"], steps: [FIND, write("bot")], reply: "Fixed the cart." },
    { key: "profile-back", match: ["#Profile finished"], reply: "All drawn." },
  ]]]);
  const stillWorking = async (revision: number) => {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(await states(bot)).toEqual([["Shop app", revision, "working"]]);
  };
  await say(bot, "Draw the shop.");
  await turnEnded(bot, "job");
  await Promise.all([holding("bea-cart"), holding("bea-profile")]);
  await stillWorking(2);

  letGo("bea-cart");
  await turnEnded(bot, "cart-back");
  await stillWorking(3);

  letGo("bea-profile");
  await expect.poll(() => states(bot), POLL).toEqual([["Shop app", 3, "done"]]);
  expect(turnOf(bot, "profile-back")).toBeTruthy();
  await expect.poll(async () => (await cards(bot.threadId))[0]!.design.picture?.file).toMatch(/-3\.png$/);
}, 120_000);

it("shows what a helper of a helper draws on the card of the job it belongs to, also after the person asked for something new", async () => {
  const bot = await newBot("Cy");
  script([[bot, [
    { key: "job", match: ["Draw the shop."], steps: [start("Pages")], reply: "A helper is on it." },
    { key: "pages", match: ["Do Pages."], steps: [start("Cart")], reply: "Waiting for the cart." },
    { key: "cart", match: ["Do Cart."], steps: [newDesign("Shop app")], ...held("cy-cart"), reply: "The cart is drawn." },
    { key: "poster", match: ["Draw a poster."], steps: [newDesign("Poster")], reply: "Here is the poster." },
    { key: "cart-back", match: ["#Cart finished"], steps: [{ ...FIND, capture: { design: "(dsg_[0-9a-f]{8}) \\| Shop app" } }, write("pages")], reply: "The pages are drawn." },
    { key: "back", match: ["#Pages finished"], repeat: true, reply: "All drawn." },
  ]]]);
  await say(bot, "Draw the shop.");
  await holding("cy-cart");
  await turnEnded(bot, "pages");
  expect(await states(bot)).toEqual([["Shop app", 1, "working"]]);

  await say(bot, "Draw a poster.");
  await expect.poll(() => states(bot), POLL).toEqual([["Shop app", 1, "working"], ["Poster", 1, "done"]]);

  letGo("cy-cart");
  await expect.poll(() => states(bot), POLL).toEqual([["Shop app", 2, "done"], ["Poster", 1, "done"]]);
  for (const key of ["pages", "cart"]) expect(await cards(turnOf(bot, key).threadId)).toEqual([]);
}, 120_000);

it("ends the card as stopped when the person stops the job while a helper still draws", async () => {
  const bot = await newBot("Dee");
  script([[bot, [
    { key: "job", match: ["Draw the shop."], steps: [newDesign("Shop app"), start("Cart")], reply: "A helper is on it." },
    { key: "cart", match: ["Do Cart."], steps: [FIND, write("cart")], ...held("dee-cart"), reply: "The cart is drawn." },
  ]]]);
  await say(bot, "Draw the shop.");
  await turnEnded(bot, "job");
  await holding("dee-cart");
  await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId });
  await expect.poll(() => states(bot), POLL).toEqual([["Shop app", 2, "stopped"]]);
}, 120_000);

it("lets the later of two helpers win on one Screen, and tells it when the other deleted what it changes", async () => {
  const bot = await newBot("Eve");
  script([[bot, [{ key: "job", match: ["Draw the shop."], steps: [newDesign("Shop app"), write("Title"), write("Price")], reply: "Drawn." }]]]);
  await say(bot, "Draw the shop.");
  await turnEnded(bot, "job");
  const { id, nodes } = await designOf(bot, "Shop app");
  const [price, title] = ["Price", "Title"].map((text) => Object.keys(nodes).find((node) => nodes[node]!.text === text)!);
  const change = (code: string, more: Partial<Step> = {}) => draw({ design: id, code }, more);
  script([[bot, [
    { key: "change", match: ["Change the Screen."], steps: [start("One")], reply: "A helper is on it." },
    { key: "one", match: ["Do One."], steps: [change(`Update("${title}", { text: "One" }); Delete("${price}");`)], reply: "One is done." },
    { key: "one-back", match: ["#One finished"], steps: [start("Two")], reply: "The next is on it." },
    { key: "two", match: ["Do Two."], steps: [change(`Update("${title}", { text: "Two" });`), change(`Update("${title}", { text: "Lost" }); Update("${price}", { text: "9 euro" });`, { expectError: true })], reply: "Two is done." },
    { key: "two-back", match: ["#Two finished"], reply: "All drawn." },
  ]]]);
  await say(bot, "Change the Screen.");
  await turnEnded(bot, "two-back");
  expect(answers(turnOf(bot, "two"))[1]).toContain(`"${price}"`);
  expect(answers(turnOf(bot, "two"))[1]).toContain("Nothing was changed. Line 1: Update: ");
  expect(texts(await designOf(bot, "Shop app"))).toEqual(["Two"]);
}, 120_000);
