import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";

import type { Design, DesignSummary } from "../../packages/shared/design/design.ts";
import { designAfter, type DesignChangedFrame, type DesignFrame } from "../../packages/shared/design/live.ts";
import { designPath, designsPath } from "../../packages/shared/design/routes.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { openSse } from "./testing/sse.ts";

const POLL = { timeout: 40_000, interval: 250 };

let linked: LinkedServers;
let home: LinkedServer;
let laptop: LinkedServer;
let bot: { id: string; threadId: string };

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const response = await fetch(server.url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const answer = await response.json();
  expect(response.ok, `${method} ${path}: ${JSON.stringify(answer)}`).toBe(true);
  return answer;
}

type ScriptedTurn = { botId: string; evidence: Array<{ step?: unknown; response?: { result: { content: Array<{ text: string }> } } }> };
const toolAnswers = (server: LinkedServer, botId: string): string[] => (existsSync(`${server.planPath}.evidence.jsonl`) ? readFileSync(`${server.planPath}.evidence.jsonl`, "utf8").trim().split("\n") : [])
  .map((line) => JSON.parse(line) as ScriptedTurn).filter((turn) => turn.botId === botId)
  .flatMap((turn) => turn.evidence.filter((entry) => entry.step).map((entry) => entry.response!.result.content[0]!.text));

beforeAll(async () => {
  linked = await launchLinkedServers(["home-a", "laptop-c"], { scripted: true });
  [home, laptop] = linked.servers as [LinkedServer, LinkedServer];
  await api(home, "PUT", "/api/home", { home: home.id });
  bot = (await api(laptop, "POST", "/api/bots", { name: "Ada" })).bot;
  await vi.waitFor(async () => expect((await api(home, "GET", "/api/bots?messages=0")).bots.map((one: { id: string }) => one.id)).toContain(bot.id), POLL);
}, 120_000);
afterAll(() => linked?.close(), 60_000);

it("keeps an app on another Device up with a Design, and lets it rename and delete it there", async () => {
  const live = await openSse(`${home.url}/api/events`);
  try {
    const frames = () => live.frames.filter((frame): frame is DesignFrame => String(frame.kind).startsWith("design.") && frame.botId === bot.id);
    const blocks = () => frames().filter((frame): frame is DesignChangedFrame => frame.kind === "design.changed" && Boolean(frame.change));
    const listed = async (): Promise<DesignSummary[]> => (await api(home, "GET", designsPath(bot.id))).designs;
    const drawTurn = async (...blocksOfCode: Array<Record<string, unknown>>) => {
      const before = (await listed())[0]?.revision ?? 0;
      const steps = blocksOfCode.map((args) => ({ tool: "draw_design", arguments: args }));
      writeFileSync(laptop.planPath, JSON.stringify({ [bot.id]: { steps, resumeSteps: steps, reply: "Done.", resumeReply: "Done." } }));
      await api(home, "POST", `/api/bots/${bot.id}/messages`, { text: "Draw it.", threadId: bot.threadId });
      await expect.poll(async () => (await listed())[0]?.picture?.file, POLL).toMatch(new RegExp(`-${before + steps.length}\\.png$`));
    };
    await drawTurn({ name: "Shop app", code: `Insert("canvas", { type: "frame", name: "Home" });` });
    const [{ id }] = await listed() as [DesignSummary];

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

    await api(home, "DELETE", designPath(bot.id, id));
    await expect.poll(() => frames().at(-1), POLL).toMatchObject({ kind: "design.deleted", botId: bot.id, designId: id });
    expect((await api(laptop, "GET", designsPath(bot.id))).designs).toEqual([]);
  } finally {
    live.close();
  }
}, 180_000);

it("refuses Designs to a helper on another Device, and starts none there", async () => {
  const calls = [
    { tool: "draw_design", arguments: { name: "Lost", code: `Insert("canvas", { type: "frame" });` }, expectError: true },
    { tool: "read_design", arguments: {}, expectError: true },
    { tool: "delete_design", arguments: { design: "dsg_00000000" }, expectError: true },
  ];
  writeFileSync(home.planPath, JSON.stringify({ [bot.id]: { steps: calls, reply: "Couldn't draw." } }));
  writeFileSync(laptop.planPath, JSON.stringify({ [bot.id]: { script: [
    { key: "job", match: ["Draw it over there."], steps: [{ tool: "start_thread", arguments: { title: "Cart", message: "Draw the cart.", device: "home-a" } }], reply: "A helper is on it." },
    { key: "back", match: ["#Cart"], repeat: true, reply: "It couldn't." },
  ] } }));
  await api(laptop, "POST", `/api/bots/${bot.id}/messages`, { text: "Draw it over there.", threadId: bot.threadId });
  await expect.poll(() => toolAnswers(home, bot.id).length, POLL).toBe(3);
  for (const refusal of toolAnswers(home, bot.id)) expect(refusal).toContain("This thread runs on another device than Ada's Designs, which are on laptop-c, and can't reach them yet.");
  expect(existsSync(join(home.dataDir, "designs"))).toBe(false);
}, 120_000);

it("says so when the bot whose Designs are asked for lives on another Device", async () => {
  const { bot: reader } = await api(home, "POST", "/api/bots", { name: "Bea" });
  const steps = [{ tool: "read_design", arguments: { bot: "Ada" }, expectError: true }];
  writeFileSync(home.planPath, JSON.stringify({ [reader.id]: { script: [{ key: "read", match: ["Read Ada's shop."], steps, reply: "Couldn't." }] } }));
  await api(home, "POST", `/api/bots/${reader.id}/messages`, { text: "Read Ada's shop.", threadId: reader.threadId });
  await expect.poll(() => toolAnswers(home, reader.id).length, POLL).toBe(1);
  expect(toolAnswers(home, reader.id)[0]).toBe("Ada lives on laptop-c, and Designs there can't be read from this device yet. Ask Ada for what you need, with coordinate_bots.");
}, 120_000);
