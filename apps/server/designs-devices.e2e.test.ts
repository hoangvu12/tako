import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { dirname, join, relative } from "node:path";
import { json } from "node:stream/consumers";
import { afterAll, beforeAll, expect, it, vi, onTestFinished } from "vite-plus/test";

import { DEVICE_THREAD_CARD, TAKO_ACTION_CARD } from "../../packages/shared/ask-first.ts";
import type { DesignCardPayload } from "../../packages/shared/design/card.ts";
import type { Design, DesignSummary } from "../../packages/shared/design/design.ts";
import { designAfter, type DesignChangedFrame, type DesignFrame } from "../../packages/shared/design/live.ts";
import { designExportFilePath, designExportPath, designExportsPath, designFilePath, designPath, designPicturePath, designsPath } from "../../packages/shared/design/routes.ts";
import { decodePng, encodePng } from "../../scripts/testing/png.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { setMode } from "./testing/permission-mode.ts";
import { alwaysAllowBotsOn } from "./testing/your-computer.ts";
import { openSse } from "./testing/sse.ts";

const POLL = { timeout: 60_000, interval: 250 };
const LONGER_THAN_HELPERS_ARE_ASKED_MS = 4_000;

type Bot = { id: string; threadId: string };
type Step = { tool: string; arguments: Record<string, unknown>; expectError?: boolean; capture?: Record<string, string> };
type Entry = { key: string; match: string[]; repeat?: boolean; steps?: Step[]; reply: string; readyFile?: string; gateFile?: string };
type Answered = { step?: unknown; response?: { result: { content: Array<{ type: string; text?: string; data?: string }> } } };
type Turn = { botId: string; planKey?: string; threadId: string; evidence: Answered[] };

let linked: LinkedServers;
let home: LinkedServer;
let laptop: LinkedServer;
let desktop: LinkedServer;

async function ask(server: LinkedServer, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(server.url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}
async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const answer = await ask(server, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
}
async function bytesAt(server: LinkedServer, path: string): Promise<Buffer> {
  const response = await fetch(server.url + path);
  expect(response.status, path).toBe(200);
  return Buffer.from(await response.arrayBuffer());
}

const turnsOf = (server: LinkedServer, botId: string): Turn[] => (existsSync(`${server.planPath}.evidence.jsonl`) ? readFileSync(`${server.planPath}.evidence.jsonl`, "utf8").trim().split("\n") : [])
  .map((line) => JSON.parse(line) as Turn).filter((turn) => turn.botId === botId);
const contentOf = (turn: Turn) => turn.evidence.filter((entry) => entry.step).map((entry) => entry.response!.result.content);
const toolAnswers = (server: LinkedServer, botId: string): string[] => turnsOf(server, botId).flatMap(contentOf).map(([first]) => first!.text!);
async function turnOf(server: LinkedServer, bot: Bot, key: string): Promise<Turn> {
  const found = () => turnsOf(server, bot.id).find((turn) => turn.planKey === key);
  await expect.poll(() => Boolean(found()), POLL).toBe(true);
  return found()!;
}

async function newBot(server: LinkedServer, name: string): Promise<Bot> {
  const { bot } = await api(server, "POST", "/api/bots", { name });
  await vi.waitFor(async () => expect((await api(home, "GET", "/api/bots?messages=0")).bots.map((one: Bot) => one.id)).toContain(bot.id), POLL);
  return bot;
}
const script = (server: LinkedServer, bot: Bot, entries: Entry[]) => writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { script: entries } }));
const say = (bot: Bot, text: string) => api(home, "POST", `/api/bots/${bot.id}/messages`, { text, threadId: bot.threadId });

const fileOn = (server: LinkedServer, name: string) => join(server.dataDir, name);
const held = (server: LinkedServer, name: string) => ({ readyFile: fileOn(server, `${name}.ready`), gateFile: fileOn(server, `${name}.gate`) });
const holding = (server: LinkedServer, name: string) => expect.poll(() => existsSync(fileOn(server, `${name}.ready`)), POLL).toBe(true);
const letGo = (server: LinkedServer, name: string) => writeFileSync(fileOn(server, `${name}.gate`), "go");

const cards = async (server: LinkedServer, threadId: string): Promise<Array<{ id: string; design: DesignCardPayload }>> =>
  (await api(server, "GET", `/api/threads/${threadId}/messages`)).messages.filter((message: any) => message.kind === "design");
const states = async (bot: Bot) => (await cards(home, bot.threadId)).map(({ design }) => [design.name, design.revision, design.state]);
const listed = async (server: LinkedServer, bot: Bot): Promise<DesignSummary[]> => (await api(server, "GET", designsPath(bot.id))).designs;
const pictured = (bot: Bot) => expect.poll(async () => {
  const [shown, list] = [await cards(home, bot.threadId), await listed(home, bot)];
  return shown.every(({ design }) => design.state !== "working" && design.picture?.file.endsWith(`-${design.revision}.png`)) && list.every(({ picture, revision }) => picture?.file.endsWith(`-${revision}.png`));
}, POLL).toBe(true);

const draw = (args: Record<string, unknown>, more: Partial<Step> = {}): Step => ({ tool: "draw_design", arguments: args, ...more });
const newDesign = (name: string) => draw({ name, code: `Insert("canvas", { type: "frame", name: "Home", width: 390, height: 200 });` }, { capture: { design: "\\((dsg_[0-9a-f]{8})\\)" } });
const FIND: Step = { tool: "read_design", arguments: {}, capture: { design: "(dsg_[0-9a-f]{8})" } };
const writes = (text: string) => draw({ design: "{{design}}", code: `Insert(Get()[0].id, { type: "text", text: "${text}" });` });
const start = (title: string, device: LinkedServer): Step => ({ tool: "start_thread", arguments: { title, message: `Do ${title}.`, device: device.host } });

function photoIn(server: LinkedServer, bot: Bot): { path: string; bytes: Buffer } {
  const path = join(server.dataDir, "workspaces", bot.id, "photo.png");
  const bytes = encodePng(30, 20, () => [255, 0, 0]);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
  return { path, bytes };
}
const pictureOfImage = (path: string) => `TakeScreenshot(Insert(Get()[0].id, { type: "image", src: ${JSON.stringify(path)} }));`;
const A_SHARED_BUTTON = `SetVariables({ "--accent": "#e4572e" });
  Insert("parts", { type: "frame", name: "Button", width: 120, height: 40, background: "var(--accent)" });
  Insert(Get()[0].id, { type: "part", part: "Button", borderRadius: 8 });`;

function callAs(caller: LinkedServer, to: LinkedServer, route: string, input: unknown): Promise<{ status: number; body: any }> {
  const body = JSON.stringify(input);
  return new Promise((resolve, reject) => {
    const sent = request({
      host: to.address, port: linked.linkPort, path: `/link/${route}`, method: "POST", localAddress: caller.address,
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), "x-tako-device": caller.id },
    }, (answer) => void json(answer).then((said) => resolve({ status: answer.statusCode!, body: said }), reject));
    sent.on("error", reject).end(body);
  });
}

beforeAll(async () => {
  linked = await launchLinkedServers(["home-a", "laptop-c", "desktop-f"], { scripted: true, wires: true, env: { TAKO_TEST_MOVE_UNANSWERED_MS: "5000" } });
  [home, laptop, desktop] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
  await alwaysAllowBotsOn(linked.servers);
  await api(home, "PUT", "/api/home", { home: home.id });
}, 120_000);
afterAll(() => linked?.close(), 60_000);

it("keeps an app on another Device up with a Design, and lets it export, rename and delete it there", async () => {
  const bot = await newBot(laptop, "Ada");
  const live = await openSse(`${home.url}/api/events`);
  try {
    const frames = () => live.frames.filter((frame): frame is DesignFrame => String(frame.kind).startsWith("design.") && frame.botId === bot.id);
    const blocks = () => frames().filter((frame): frame is DesignChangedFrame => frame.kind === "design.changed" && Boolean(frame.change));
    const drawTurn = async (...blocksOfCode: Array<Record<string, unknown>>) => {
      const before = (await listed(home, bot))[0]?.revision ?? 0;
      const steps = blocksOfCode.map((args) => draw(args));
      writeFileSync(laptop.planPath, JSON.stringify({ [bot.id]: { steps, resumeSteps: steps, reply: "Done.", resumeReply: "Done." } }));
      await say(bot, "Draw it.");
      await expect.poll(async () => (await listed(home, bot))[0]?.picture?.file, POLL).toMatch(new RegExp(`-${before + steps.length}\\.png$`));
    };
    await drawTurn({ name: "Shop app", code: `Insert("canvas", { type: "frame", name: "Home" });` });
    const [{ id }] = await listed(home, bot) as [DesignSummary];

    let names = 0;
    await expect.poll(async () => {
      await api(home, "PATCH", designPath(bot.id, id), { name: `Shop app ${names += 1}` });
      return blocks().length;
    }, POLL).toBeGreaterThan(0);
    const opened: Design = await api(home, "GET", designPath(bot.id, id));

    await drawTurn({ design: id, code: `Insert(Get()[0].id, { type: "text", text: "Shop" });` }, { design: id, code: `Insert("canvas", { type: "frame", name: "Cart" });` });
    await api(home, "PATCH", designPath(bot.id, id), { name: "Corner shop" });
    const design: Design = await api(home, "GET", designPath(bot.id, id));
    expect(design).toMatchObject({ name: "Corner shop", revision: opened.revision + 3 });
    await expect.poll(() => blocks().at(-1)?.design.revision, POLL).toBe(design.revision);
    expect(blocks().reduce<Design | null>((now, frame) => now && designAfter(now, frame), opened)).toEqual(design);

    const { id: exportId } = await api(home, "POST", designExportsPath(bot.id, id), { format: "png", screen: design.screens[0] });
    await expect.poll(async () => (await api(home, "GET", designExportPath(bot.id, id, exportId))).state, POLL).toBe("ready");
    expect((await bytesAt(home, designExportFilePath(bot.id, id, exportId))).subarray(1, 4).toString()).toBe("PNG");

    await api(home, "DELETE", designPath(bot.id, id));
    await expect.poll(() => frames().at(-1), POLL).toMatchObject({ kind: "design.deleted", botId: bot.id, designId: id });
    expect(await ask(home, "GET", designPath(bot.id, id))).toEqual({ status: 404, body: { error: "This Design was deleted." } });
    expect(await listed(laptop, bot)).toEqual([]);
  } finally {
    live.close();
  }
}, 180_000);

it("lets a helper on another Device draw in the Design, with a Shared part, a named value and an image from there, and shows it on the card of the chat that asked", async () => {
  const bot = await newBot(laptop, "Bea");
  const photo = photoIn(home, bot);
  script(laptop, bot, [
    { key: "job", match: ["Draw the shop."], steps: [newDesign("Shop app"), start("Cart", home)], reply: "A helper is on it." },
    { key: "back", match: ["#Cart"], reply: "All drawn." },
  ]);
  script(home, bot, [{ key: "cart", match: ["Do Cart."], steps: [FIND, draw({ design: "{{design}}", code: `${A_SHARED_BUTTON}${pictureOfImage(photo.path)}` })], ...held(home, "bea-cart"), reply: "The cart is drawn." }]);
  const live = await openSse(`${desktop.url}/api/events`);
  try {
    await say(bot, "Draw the shop.");
    await holding(home, "bea-cart");
    await turnOf(laptop, bot, "job");
    await new Promise((resolve) => setTimeout(resolve, LONGER_THAN_HELPERS_ARE_ASKED_MS));
    expect(await states(bot)).toEqual([["Shop app", 2, "working"]]);

    letGo(home, "bea-cart");
    await expect.poll(() => states(bot), POLL).toEqual([["Shop app", 2, "done"]]);
    await pictured(bot);

    const cart = await turnOf(home, bot, "cart");
    expect(cart.threadId).not.toBe(bot.threadId);
    expect(await cards(home, cart.threadId)).toEqual([]);
    const blocks = live.frames.filter((frame): frame is DesignChangedFrame => frame.kind === "design.changed" && frame.botId === bot.id && Boolean(frame.change));
    expect(blocks.map(({ by }) => by?.threadId)).toEqual([bot.threadId, cart.threadId]);

    const [, drawn] = contentOf(cart);
    expect(drawn![0]!.text).toContain("is now at revision 2.");
    expect(drawn!.filter(({ type }) => type === "image").map(({ data }) => Buffer.from(data!, "base64").subarray(1, 4).toString())).toEqual(["PNG"]);

    const [summary] = await listed(desktop, bot);
    const design: Design = await api(desktop, "GET", designPath(bot.id, summary!.id)), { nodes } = design;
    expect(design.variables).toEqual({ "--accent": "#e4572e" });
    expect(Object.values(nodes).filter(({ type }) => type === "part")).toMatchObject([{ part: design.parts![0], borderRadius: 8 }]);
    const { parts: _parts, variables: _variables, ...rest } = design;
    expect(blocks.reduce<Design | null>((now, frame) => now && designAfter(now, frame), { ...rest, revision: 0, screens: [], nodes: {} })).toEqual(design);
    const [image] = Object.values(nodes).filter(({ type }) => type === "image");
    expect(await bytesAt(desktop, designFilePath(bot.id, String(image!.src)))).toEqual(photo.bytes);
    expect(existsSync(join(home.dataDir, "designs", bot.id))).toBe(false);

    const asTheHelper = { callId: "call-1", botId: bot.id, helper: cart.threadId, threadId: cart.threadId, body: { action: "read" } };
    expect(await callAs(home, laptop, "design-call", asTheHelper)).toMatchObject({ status: 200, body: { status: 200 } });
    expect(await callAs(desktop, laptop, "design-call", asTheHelper)).toEqual({ status: 403, body: { error: "This thread wasn't started from there." } });
  } finally {
    live.close();
  }
}, 180_000);

it("saves what a helper on another Device exports in the bot's folder there, and not where the Design is", async () => {
  const bot = await newBot(laptop, "Kay");
  const exports = (args: Record<string, unknown>, more: Partial<Step> = {}): Step => ({ tool: "export_design", arguments: { design: "Shop app", ...args }, ...more });
  script(laptop, bot, [
    { key: "job", match: ["Draw the shop."], steps: [newDesign("Shop app"), start("Files", home)], reply: "A helper is on it." },
    { key: "back", match: ["#Files"], reply: "All saved." },
  ]);
  script(home, bot, [{ key: "files", match: ["Do Files."], steps: [exports({ format: "png", scale: 2 }), exports({ format: "html" }), exports({ format: "png", node: "n99" }, { expectError: true })], reply: "Saved." }]);
  await say(bot, "Draw the shop.");
  const [picture, page, unknown] = contentOf(await turnOf(home, bot, "files")).map(([first]) => first!.text!);

  const placeOn = (server: LinkedServer) => join(server.dataDir, "workspaces", bot.id, "files", "designs");
  const [png, html] = [join(placeOn(home), "shop-app", "home@2x.png"), join(placeOn(home), "shop-app-2", "index.html")];
  expect(picture).toContain(`\n${png} | 780 x 400`);
  const { width, height } = decodePng(readFileSync(png));
  expect([width, height]).toEqual([780, 400]);
  expect(page).toContain(`\n${html}\n`);
  expect(readFileSync(html, "utf8")).toContain("<title>Home</title>");
  expect(readFileSync(join(dirname(html), "files", "InterVariable.woff2")).subarray(0, 4).toString()).toBe("wOF2");
  expect(readFileSync(join(dirname(html), "styles.css"), "utf8")).toContain('url("files/InterVariable.woff2")');
  expect(unknown).toContain('There is no node with the id "n99" in "Shop app".');
  expect(readdirSync(placeOn(home)).sort()).toEqual(["shop-app", "shop-app-2"]);
  expect(existsSync(placeOn(laptop))).toBe(false);
}, 180_000);

it("shows what a helper of a helper draws, two Devices away, and keeps the card working until it is done", async () => {
  const bot = await newBot(laptop, "Cy");
  script(laptop, bot, [
    { key: "job", match: ["Draw the shop."], steps: [newDesign("Shop app"), start("Pages", home)], reply: "A helper is on it." },
    { key: "back", match: ["#Pages"], repeat: true, reply: "All drawn." },
  ]);
  script(home, bot, [
    { key: "pages", match: ["Do Pages."], steps: [start("Cart", desktop)], reply: "Waiting for the cart." },
    { key: "cart-back", match: ["#Cart"], reply: "The pages are drawn." },
  ]);
  script(desktop, bot, [{ key: "cart", match: ["Do Cart."], steps: [FIND, writes("cart")], ...held(desktop, "cy-cart"), reply: "The cart is drawn." }]);
  const live = await openSse(`${laptop.url}/api/events`);
  try {
    await say(bot, "Draw the shop.");
    await holding(desktop, "cy-cart");
    await new Promise((resolve) => setTimeout(resolve, LONGER_THAN_HELPERS_ARE_ASKED_MS));
    expect(await states(bot)).toEqual([["Shop app", 2, "working"]]);

    letGo(desktop, "cy-cart");
    await expect.poll(() => states(bot), POLL).toEqual([["Shop app", 2, "done"]]);
    const last = live.frames.findLast((frame): frame is DesignChangedFrame => frame.kind === "design.changed" && frame.botId === bot.id && Boolean(frame.change));
    expect(last!.by).toEqual({ threadId: (await turnOf(desktop, bot, "cart")).threadId });
  } finally {
    live.close();
  }
}, 180_000);

it("refuses a helper on another Device whose work came in from outside", async () => {
  const bot = await newBot(laptop, "Gil");
  script(laptop, bot, [
    { key: "lead", match: ["Draw the lead."], steps: [start("Lead", home)], reply: "A helper is on it." },
    { key: "back", match: ["#Lead"], reply: "It couldn't." },
  ]);
  script(home, bot, [{ key: "helper", match: ["Do Lead."], steps: [{ tool: "read_design", arguments: {}, expectError: true }, draw({ name: "Lead", code: `Insert("canvas", { type: "frame" });` }, { expectError: true })], reply: "Couldn't draw." }]);
  const { credential } = await api(laptop, "POST", "/api/webhooks", { name: "Leads", prompt: "Draw the lead.", botId: bot.id });
  const sent = await fetch(laptop.hooksUrl + new URL(credential.url).pathname, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lead: "Ada" }) });
  expect(sent.status).toBe(202);
  const { threadId } = await turnOf(home, bot, "helper");
  expect((await api(home, "GET", "/api/bots?messages=0")).bots.flatMap((one: any) => one.tasks).find((task: any) => task.threadId === threadId)).toMatchObject({ outside: true });
  const answers = toolAnswers(home, bot.id);
  expect(answers).toHaveLength(2);
  for (const answer of answers) expect(answer).toContain("aren't available for work that came in from outside");
  expect(await listed(laptop, bot)).toEqual([]);
}, 180_000);

it("asks the person in the helper's own chat before it deletes a Design on another Device", async () => {
  const bot = await newBot(laptop, "Dee");
  const everywhere = async (mode: "supervised" | "full") => { for (const device of [laptop, home]) await setMode(device.url, mode); };
  await everywhere("supervised");
  onTestFinished(() => everywhere("full"));
  script(laptop, bot, [
    { key: "job", match: ["Tidy up."], steps: [newDesign("Old"), start("Tidy", home)], reply: "A helper is on it." },
    { key: "again", match: ["Tidy again."], steps: [start("Sweep", home)], reply: "Another helper is on it." },
    { key: "back", match: ["#Tidy"], reply: "Not tidied." },
    { key: "swept", match: ["#Sweep"], reply: "Tidied." },
  ]);
  const deletes = { tool: "delete_design", arguments: { design: "{{design}}" } };
  script(home, bot, [
    { key: "tidy", match: ["Do Tidy."], steps: [FIND, { ...deletes, expectError: true }, { ...deletes, expectError: true }], reply: "Not deleted.", ...held(home, "dee-tidy") },
    { key: "sweep", match: ["Do Sweep."], steps: [FIND, deletes], reply: "Deleted." },
  ]);
  const openCards = async (server: LinkedServer, threadId: string, tool: string) => ((await api(server, "GET", `/api/threads/${threadId}/messages`)).messages as any[]).map((message) => message.card).filter((card) => card?.tool === tool && !card.answered);
  const answers = async (server: LinkedServer, threadId: string, tool: string, behavior: "allow" | "deny") => {
    await expect.poll(async () => (await openCards(server, threadId, tool)).length, POLL).toBe(1);
    const [card] = await openCards(server, threadId, tool);
    await api(server, "POST", `/api/threads/${threadId}/respond`, { requestId: card.requestId, behavior });
    return card;
  };
  const helpers = async (): Promise<string[]> => ((await api(laptop, "GET", `/api/threads/${bot.threadId}/messages`)).messages as any[]).flatMap((message) => message.opened ? [message.opened.threadId] : []);
  await say(bot, "Tidy up.");
  await answers(laptop, bot.threadId, DEVICE_THREAD_CARD, "allow");
  await expect.poll(async () => (await helpers()).length, POLL).toBe(1);
  const [tidy] = await helpers();

  expect(await answers(home, tidy!, TAKO_ACTION_CARD, "deny")).toMatchObject({ title: "Delete a Design", subtitle: '"Old", 1 Screen' });
  await expect.poll(async () => (await cards(home, bot.threadId)).length, POLL).toBe(1);
  letGo(home, "dee-tidy");
  const [, denied, again] = contentOf(await turnOf(home, bot, "tidy"));
  expect(denied![0]!.text).toContain("The person did not allow this, so nothing changed.");
  expect(again![0]!.text).toContain("the person already said no to this exact step in this chat");
  expect(await openCards(home, tidy!, TAKO_ACTION_CARD)).toEqual([]);
  expect(await listed(laptop, bot)).toHaveLength(1);

  await turnOf(laptop, bot, "back");
  await say(bot, "Tidy again.");
  await answers(laptop, bot.threadId, DEVICE_THREAD_CARD, "allow");
  await expect.poll(async () => (await helpers()).length, POLL).toBe(2);
  await answers(home, (await helpers())[1]!, TAKO_ACTION_CARD, "allow");
  await expect.poll(() => listed(laptop, bot), POLL).toEqual([]);
  const [, deleted] = contentOf(await turnOf(home, bot, "sweep"));
  expect(deleted![0]!.text).toBe('"Old" is deleted. Its cards in the chat keep their pictures.');
}, 180_000);

it("says why when the Device with the Designs is offline, to the app and to a helper", async () => {
  const bot = await newBot(laptop, "Eve");
  script(laptop, bot, [
    { key: "job", match: ["Draw the shop."], steps: [newDesign("Shop app")], reply: "Drawn." },
    { key: "again", match: ["Try again."], steps: [start("Bag", home)], reply: "A helper is on it." },
    { key: "bag-back", match: ["#Bag"], reply: "It couldn't." },
  ]);
  const refusedRead: Step = { tool: "read_design", arguments: {}, expectError: true };
  script(home, bot, [
    { key: "bag", match: ["Do Bag."], steps: [refusedRead, refusedRead], reply: "Couldn't draw." },
  ]);
  const toLaptop = linked.wires[1]!;
  await say(bot, "Draw the shop.");
  await turnOf(laptop, bot, "job");
  const [{ id }] = await listed(laptop, bot) as [DesignSummary];
  const paths = [designsPath(bot.id), designPath(bot.id, id)];
  const letCallsGo = toLaptop.hold(({ route }) => route === "design-call");
  const openCall = () => toLaptop.passed.some(({ route, ended }) => route === "design-call" && !ended);
  await say(bot, "Try again.");
  await expect.poll(openCall, POLL).toBe(true);
  await laptop.stop();
  try {
    letCallsGo();
    await expect.poll(() => toolAnswers(home, bot.id).length, POLL).toBe(2);
    const [cutOff, offline] = toolAnswers(home, bot.id);
    expect(cutOff).toMatch(/^Your Designs are on laptop-c\. laptop-c is offline .*It may have done this all the same, so look with read_design before you try again\.$/);
    expect(offline).toMatch(/^Not done: your Designs are on laptop-c\. laptop-c is offline .*Put what you have in your result instead\.$/);
    for (const path of paths) {
      expect(await ask(home, "GET", path)).toEqual({ status: 503, body: { error: expect.stringMatching(/^laptop-c is offline \(last seen .*\)\.$/) } });
    }
  } finally {
    await laptop.start();
  }
  expect(await listed(home, bot)).toMatchObject([{ id, name: "Shop app" }]);
}, 180_000);

it("ends the card as stopped when the Device a helper draws on goes away", async () => {
  const bot = await newBot(laptop, "Fay");
  script(laptop, bot, [{ key: "job", match: ["Draw the shop."], steps: [newDesign("Shop app"), start("Cart", desktop)], reply: "A helper is on it." }]);
  script(desktop, bot, [{ key: "cart", match: ["Do Cart."], steps: [FIND, writes("cart")], ...held(desktop, "fay-cart"), reply: "The cart is drawn." }]);
  await say(bot, "Draw the shop.");
  await holding(desktop, "fay-cart");
  await turnOf(laptop, bot, "job");
  await desktop.stop();
  try {
    await expect.poll(() => states(bot), POLL).toEqual([["Shop app", 2, "stopped"]]);
  } finally {
    await desktop.start();
  }
}, 180_000);

const hashOf = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const filesOf = (server: LinkedServer, bot: Bot): Record<string, string> => {
  const folder = join(server.dataDir, "designs", bot.id);
  if (!existsSync(folder)) return {};
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && !entry.name.endsWith(".summary.json")).map((entry) => join(entry.parentPath, entry.name));
  return Object.fromEntries(files.map((file) => [relative(folder, file), hashOf(readFileSync(file))]));
};
async function startMove(bot: Bot, from: LinkedServer, to: LinkedServer): Promise<void> {
  const asked = await ask(from, "POST", `/api/device-moves/${bot.id}`, { deviceId: to.id });
  expect(asked.status === 409 ? await ask(from, "POST", `/api/device-moves/${bot.id}`, { deviceId: to.id, confirm: asked.body.confirm }) : asked).toMatchObject({ status: 202 });
}
const moveState = async (server: LinkedServer, bot: Bot) => (await api(server, "GET", `/api/device-moves/${bot.id}`)).move?.state;

it("moves every Design, image and card picture with its bot, loses nothing when a move is interrupted, and goes on drawing there", async () => {
  const bot = await newBot(laptop, "Gil");
  const logo = join(laptop.dataDir, "workspaces", bot.id, "logo.svg");
  mkdirSync(dirname(logo), { recursive: true });
  writeFileSync(logo, `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><path fill="#16302b" d="M0 0h40v20H0z"/></svg>`);
  script(laptop, bot, [{ key: "job", match: ["Draw both."], steps: [newDesign("Shop app"), draw({ design: "{{design}}", code: pictureOfImage(logo) }), newDesign("Poster")], reply: "Both are drawn." }]);
  await say(bot, "Draw both.");
  await expect.poll(() => states(bot), POLL).toEqual([["Shop app", 2, "done"], ["Poster", 1, "done"]]);
  await pictured(bot);
  writeFileSync(join(laptop.dataDir, "designs", bot.id, "files", "letters.woff2"), "a font");
  const before = { files: filesOf(laptop, bot), list: await listed(home, bot), cards: await cards(home, bot.threadId) };
  expect(Object.keys(before.files).map((file) => file.split("/")[0]).sort()).toEqual([...before.list.map(({ id }) => `${id}.json`), "files", "files", "files", "pictures", "pictures", "pictures", "pictures"].sort());

  const toDesktop = linked.wires[2]!;
  const release = toDesktop.hold(({ route }) => route === "bot-move-done");
  await startMove(bot, laptop, desktop);
  await expect.poll(() => toDesktop.passed.some(({ route }) => route === "bot-move-done"), POLL).toBe(true);
  expect(filesOf(desktop, bot)).toEqual(before.files);
  await desktop.stop();
  try {
    release();
    await expect.poll(() => moveState(laptop, bot), POLL).toBe("failed");
    expect(filesOf(laptop, bot)).toEqual(before.files);
    expect(await listed(home, bot)).toEqual(before.list);
  } finally {
    await desktop.start();
  }
  await expect.poll(() => filesOf(desktop, bot), POLL).toEqual({});

  await startMove(bot, laptop, desktop);
  await expect.poll(() => moveState(laptop, bot), POLL).toBe("moved");
  expect(filesOf(desktop, bot)).toEqual(before.files);
  expect(filesOf(laptop, bot)).toEqual({});
  const [aside] = readdirSync(join(laptop.dataDir, "set-aside-bots")).filter((name) => name.startsWith("Gil "));
  expect(existsSync(join(laptop.dataDir, "set-aside-bots", aside!, "designs", bot.id, "files", "letters.woff2"))).toBe(true);

  await expect.poll(async () => (await ask(home, "GET", designsPath(bot.id))).body.designs, POLL).toEqual(before.list);
  const after = await cards(home, bot.threadId);
  expect(after.map(({ design }) => design)).toEqual(before.cards.map(({ design }) => design));
  for (const { design: { picture } } of after) {
    await expect.poll(() => bytesAt(home, designPicturePath(bot.id, picture!.file)).then(hashOf), POLL).toBe(before.files[join("pictures", picture!.file)]);
  }
  const shop = before.list.find(({ name }) => name === "Shop app")!;
  const { nodes }: Design = await api(laptop, "GET", designPath(bot.id, shop.id));
  const [image] = Object.values(nodes).filter(({ type }) => type === "image");
  expect(hashOf(await bytesAt(laptop, designFilePath(bot.id, String(image!.src))))).toBe(before.files[join("files", String(image!.src))]);

  script(desktop, bot, [{ key: "more", match: ["Add a title."], steps: [draw({ design: shop.id, code: `Insert(Get()[0].id, { type: "text", text: "Shop" });` })], reply: "Added." }]);
  await say(bot, "Add a title.");
  await expect.poll(async () => (await states(bot)).at(-1), POLL).toEqual(["Shop app", 3, "done"]);
  await pictured(bot);
  expect(await api(home, "PATCH", designPath(bot.id, shop.id), { name: "Corner shop" })).toMatchObject({ name: "Corner shop", revision: 4 });
}, 240_000);

it("moves a bot only after its drawing job is over, helpers elsewhere included", async () => {
  const bot = await newBot(laptop, "Hal");
  script(laptop, bot, [
    { key: "job", match: ["Draw the shop."], steps: [newDesign("Shop app"), start("Cart", home)], reply: "A helper is on it." },
    { key: "back", match: ["#Cart"], reply: "All drawn." },
  ]);
  script(home, bot, [{ key: "cart", match: ["Do Cart."], steps: [FIND, writes("cart")], ...held(home, "hal-cart"), reply: "The cart is drawn." }]);
  await say(bot, "Draw the shop.");
  await holding(home, "hal-cart");
  await turnOf(laptop, bot, "job");
  await startMove(bot, laptop, desktop);
  await new Promise((resolve) => setTimeout(resolve, LONGER_THAN_HELPERS_ARE_ASKED_MS));
  expect(await moveState(laptop, bot)).toBe("moving");
  expect(await states(bot)).toEqual([["Shop app", 2, "working"]]);

  letGo(home, "hal-cart");
  await expect.poll(() => moveState(laptop, bot), POLL).toBe("moved");
  await turnOf(laptop, bot, "back");
  await expect.poll(() => states(bot), POLL).toEqual([["Shop app", 2, "done"]]);
  const [card] = await cards(home, bot.threadId);
  expect(card!.design.picture!.file).toMatch(/-2\.png$/);
  await bytesAt(home, designPicturePath(bot.id, card!.design.picture!.file));
}, 240_000);

it("says so when the bot whose Designs are asked for lives on another Device", async () => {
  await newBot(laptop, "Ivy");
  const reader = await newBot(home, "Jo");
  script(home, reader, [{ key: "read", match: ["Read Ivy's shop."], steps: [{ tool: "read_design", arguments: { bot: "Ivy" }, expectError: true }], reply: "Couldn't." }]);
  await say(reader, "Read Ivy's shop.");
  await expect.poll(() => toolAnswers(home, reader.id).length, POLL).toBe(1);
  expect(toolAnswers(home, reader.id)[0]).toBe("Ivy lives on laptop-c, and Designs there can't be read from this device yet. Ask Ivy for what you need, with coordinate_bots.");
}, 120_000);
