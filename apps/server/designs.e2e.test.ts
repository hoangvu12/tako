import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { DesignCardPayload } from "../../packages/shared/design/card.ts";
import type { Design } from "../../packages/shared/design/design.ts";
import { designPath, designPicturePath, designsPath } from "../../packages/shared/design/routes.ts";
import { runControlDusk } from "../../scripts/control-dusk.ts";
import { connectMcp } from "./testing/mounted-mcp.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";

let server: RestartableServer;
beforeAll(async () => { server = await launchRestartableServer({ scripted: true }); }, 90_000);
afterAll(() => server?.close());

type Step = { tool?: string; internal?: string; arguments: Record<string, unknown>; expectError?: boolean; capture?: Record<string, string> };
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
const turnsOf = (botId: string): any[] => (existsSync(`${server.planPath}.evidence.jsonl`) ? readFileSync(`${server.planPath}.evidence.jsonl`, "utf8").trim().split("\n") : [])
  .map((line) => JSON.parse(line)).filter((turn) => turn.botId === botId);
const plan = (botId: string, steps: Step[], more: Record<string, unknown> = {}) =>
  writeFileSync(server.planPath, JSON.stringify({ [botId]: { steps, resumeSteps: steps, reply: "Done.", resumeReply: "Done.", ...more } }));
const settled = (bot: Bot, turns: number) => expect.poll(async () => turnsOf(bot.id).length >= turns
  && !(await api("GET", "/api/bots?messages=0")).bots.find((one: any) => one.id === bot.id).busy, { timeout: 40_000 }).toBe(true);
const answers = (turn: any): string[] => turn.evidence.filter((entry: any) => entry.step).map((entry: any) => entry.response.result?.content[0].text ?? entry.response.error.message);

async function turn(bot: Bot, steps: Step[], text = "Draw it.", more: Record<string, unknown> = {}): Promise<string[]> {
  const before = turnsOf(bot.id).length;
  plan(bot.id, steps);
  await api("POST", `/api/bots/${bot.id}/messages`, { text, threadId: bot.threadId, ...more }, 202);
  await settled(bot, before + 1);
  return answers(turnsOf(bot.id).at(-1));
}

async function withTools<T>(use: (draw: (args: Record<string, unknown>) => Promise<string>) => Promise<T>): Promise<T> {
  const tools = connectMcp(JSON.parse(readFileSync(join(server.dataDir, "fake-claude-dump.json"), "utf8")).mcpConfig.mcpServers.agents);
  try {
    await tools.request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "fixture", version: "1" } });
    return await use(async (args) => (await tools.request("tools/call", { name: "draw_design", arguments: args })).result!.content![0]!.text!);
  } finally {
    await tools.close();
  }
}

async function openTurn(bot: Bot, steps: Step[], name: string): Promise<{ finish: () => Promise<void> }> {
  const [readyFile, gateFile] = [join(server.dataDir, `${name}.ready`), join(server.dataDir, `${name}.gate`)];
  const before = turnsOf(bot.id).length;
  plan(bot.id, steps, { readyFile, gateFile });
  await api("POST", `/api/bots/${bot.id}/messages`, { text: "Draw it.", threadId: bot.threadId }, 202);
  await expect.poll(() => existsSync(readyFile), { timeout: 40_000 }).toBe(true);
  return { finish: async () => { writeFileSync(gateFile, "go"); await settled(bot, before + 1); } };
}

const cards = async (threadId: string): Promise<Array<{ id: string; text: string; design: DesignCardPayload }>> =>
  (await api("GET", `/api/threads/${threadId}/messages`)).messages.filter((message: any) => message.kind === "design");
const designsOf = async (bot: Bot) => (await api("GET", designsPath(bot.id))).designs;
const theDesign = async (bot: Bot): Promise<Design> => api("GET", designPath(bot.id, (await designsOf(bot))[0].id));
const pictured = (threadId: string, revision: number) => expect.poll(async () => (await cards(threadId)).at(-1)?.design.picture?.file, { timeout: 15_000 }).toMatch(new RegExp(`-${revision}\\.png$`));

const cutOffTurnResumed = (bot: Bot) => expect.poll(() => turnsOf(bot.id).some((one) => !answers(one).length), { timeout: 40_000 }).toBe(true);

const draw = (args: Record<string, unknown>, more: Partial<Step> = {}): Step => ({ tool: "draw_design", arguments: args, ...more });
const KEEP_ID = { capture: { design: "\\((dsg_[0-9a-f]{8})\\)" } };
const HOME = `return Insert("canvas", { type: "frame", name: "Home", width: 390, children: [{ type: "text", name: "Title", text: "Shop" }] });`;
const CART = `Insert("canvas", { type: "frame", name: "Cart", left: 490, width: 390, height: 844 });`;

it("draws a Design with a card in the chat, goes on with it in the same turn, and closes the card when the turn ends", async () => {
  const bot = await newBot("Ada");
  const open = await openTurn(bot, [draw({ name: "Shop app", code: HOME }, KEEP_ID), draw({ design: "{{design}}", code: CART })], "same-turn");

  const design = await theDesign(bot);
  expect(design).toMatchObject({ v: 1, botId: bot.id, name: "Shop app", revision: 2 });
  expect(design.screens.map((id) => design.nodes[id]!.name)).toEqual(["Home", "Cart"]);
  const [working, ...others] = await cards(bot.threadId);
  expect(others).toEqual([]);
  expect(working).toMatchObject({ text: "[Design] Shop app: Home, Cart", design: { botId: bot.id, designId: design.id, revision: 2, state: "working" } });
  expect(working!.design.screens).toEqual(design.screens.map((id) => ({ id, name: design.nodes[id]!.name })));

  await open.finish();
  expect(answers(turnsOf(bot.id).at(-1))).toEqual([
    `"Shop app" (${design.id}) is now at revision 1.\nReturned: ${design.screens[0]}`,
    `"Shop app" (${design.id}) is now at revision 2.`,
  ]);
  await pictured(bot.threadId, 2);
  const [done, ...more] = await cards(bot.threadId);
  expect(more).toEqual([]);
  expect(done).toMatchObject({ id: working!.id, design: { revision: 2, state: "done" } });
  const picture = await fetch(server.url + designPicturePath(bot.id, done!.design.picture!.file), { headers: { origin: server.url } });
  expect(picture.headers.get("content-type")).toBe("image/png");
  const bytes = Buffer.from(await picture.arrayBuffer());
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([done!.design.picture!.w, done!.design.picture!.h]);

  const [answer, listed, part] = await turn(bot, [
    draw({ design: design.id, code: `const [home] = Get(); Update(home.children[0].id, { text: "Corner shop" });` }),
    { tool: "read_design", arguments: {} },
    { tool: "read_design", arguments: { design: design.id, node: design.nodes[design.screens[0]!]!.children![0] } },
  ], "Call it Corner shop.", { replyToId: done!.id });
  expect(answer).toBe(`"Shop app" (${design.id}) is now at revision 3.`);
  expect(listed).toContain(`${design.id} | Shop app | 2 Screens | revision 3 | changed `);
  expect(JSON.parse(part!.split("\n")[1]!)).toMatchObject({ type: "text", name: "Title", text: "Corner shop" });
  expect(JSON.stringify(turnsOf(bot.id).at(-1).prompt)).toContain("[Design] Shop app: Home, Cart");
  await expect.poll(async () => (await cards(bot.threadId)).map((card) => [card.text, card.design.revision, card.design.state]))
    .toEqual([["[Design] Shop app: Home, Cart", 2, "done"], ["[Design] Shop app: Home", 3, "done"]]);

  const found = await api("GET", "/api/search?q=Shop%20app");
  expect(JSON.stringify(found)).toContain(done!.id);
  const exported = await (await fetch(`${server.url}/api/threads/${bot.threadId}/export`, { headers: { origin: server.url } })).text();
  expect(exported).toContain("[Design] Shop app: Home, Cart");
}, 120_000);

it("changes nothing when a block fails, and says where and what is allowed", async () => {
  const bot = await newBot("Bea");
  const failing = (code: string) => draw({ design: "{{design}}", code: `Insert("canvas", { type: "frame", name: "Lost" });\n${code}` }, { expectError: true });
  const [, ...errors] = await turn(bot, [
    draw({ name: "Poster", code: HOME }, KEEP_ID),
    failing(`Get()[7].id;`),
    failing(`for (;;) Get();`),
    failing(`const kept = [];\nfor (;;) kept.push({ n: kept.length });`),
    failing(`Update(Get()[0].children[0].id, { fontWieght: 700 });`),
    draw({ name: "Empty", code: "return 1;" }, { expectError: true }),
    draw({ code: HOME }, { expectError: true }),
  ]);
  expect(errors[0]).toBe("Nothing was changed. Line 2: TypeError: cannot read property 'id' of undefined");
  expect(errors[1]).toBe("Nothing was changed. The block ran for more than 3 seconds and was stopped, at line 2 or after it.");
  expect(errors[2]).toBe("Nothing was changed. The block used more than 64 MB of memory and was stopped, at line 3 or after it.");
  expect(errors[3]).toMatch(/^Nothing was changed\. Line 2: Update: text "Title" \(\w+\) has "fontWieght", which isn't supported\. Did you mean "fontWeight"\?\nA text takes .*fontSize, fontWeight, /);
  expect(errors[4]).toContain("The block drew nothing, so no Design was made.");
  expect(errors[5]).toContain("A new Design needs a name.");
  const design = await theDesign(bot);
  expect(await designsOf(bot)).toHaveLength(1);
  expect(design).toMatchObject({ name: "Poster", revision: 1 });
  expect(Object.keys(design.nodes)).toHaveLength(2);
  expect((await cards(bot.threadId)).map((card) => card.design.revision)).toEqual([1]);
}, 120_000);

it("lands both of two blocks sent at once", async () => {
  const bot = await newBot("Cy");
  const open = await openTurn(bot, [draw({ name: "Pair", code: HOME })], "at-once");
  const { id } = await theDesign(bot);
  const sent = await withTools((drawNow) => Promise.all(["one", "two", "three"].map((name) =>
    drawNow({ design: id, code: `Insert(Get()[0].id, { type: "text", text: "${name}" });` }))));
  expect(sent.map((answer) => /revision (\d+)/.exec(answer)?.[1]).sort()).toEqual(["2", "3", "4"]);
  const design = await theDesign(bot);
  expect(design.revision).toBe(4);
  expect(Object.values(design.nodes).flatMap((node) => node.text ?? []).sort()).toEqual(["Shop", "one", "three", "two"]);
  await open.finish();
}, 120_000);

it("keeps the Design over a crash, ends the card it cut off, and draws on afterwards", async () => {
  const bot = await newBot("Dee");
  await openTurn(bot, [draw({ name: "Kept", code: HOME })], "crash");
  const before = await theDesign(bot);
  await server.stop("SIGKILL");
  plan(bot.id, []);
  await server.start();
  expect(await designsOf(bot)).toMatchObject([{ id: before.id, revision: 1 }]);
  expect(await theDesign(bot)).toEqual(before);
  await pictured(bot.threadId, 1);
  expect((await cards(bot.threadId)).map((card) => [card.design.revision, card.design.state])).toEqual([[1, "stopped"]]);

  await cutOffTurnResumed(bot);
  expect((await turn(bot, [draw({ design: before.id, code: CART })])).at(-1)).toBe(`"Kept" (${before.id}) is now at revision 2.`);
}, 120_000);

it("ends the card as stopped when the person stops the turn, and a block still running then changes nothing", async () => {
  const bot = await newBot("Eve");
  await openTurn(bot, [draw({ name: "Halted", code: HOME })], "stopped");
  const { id } = await theDesign(bot);
  const late = withTools((drawNow) => drawNow({ design: id, code: `const until = Date.now() + 2500; while (Date.now() < until); ${CART}` }));
  await new Promise((resolve) => setTimeout(resolve, 500));
  await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId });
  expect(await late).not.toContain("is now at");
  expect((await theDesign(bot)).revision).toBe(1);
  await expect.poll(async () => (await cards(bot.threadId)).map((card) => card.design.state), { timeout: 30_000 }).toEqual(["stopped"]);
}, 120_000);

it("keeps a bot's Designs from other bots, and deletes them with the bot", async () => {
  const [owner, other] = [await newBot("Flo"), await newBot("Gus")];
  await turn(owner, [draw({ name: "Private", code: HOME })]);
  const design = await theDesign(owner);
  const said = await turn(other, [
    draw({ design: design.id, code: `Delete(Get()[0].id);` }, { expectError: true }),
    { tool: "read_design", arguments: { design: design.id }, expectError: true },
    { tool: "read_design", arguments: {} },
  ]);
  expect(said[0]).toContain(`You have no Design with the id "${design.id}".`);
  expect(said[1]).toContain(`You have no Design with the id "${design.id}".`);
  expect(said[2]).toBe("You have no Designs yet.");
  expect(await theDesign(owner)).toEqual(design);
  await api("GET", designPath(other.id, design.id), undefined, 404);

  await pictured(owner.threadId, 1);
  expect(existsSync(join(server.dataDir, "designs", owner.id))).toBe(true);
  await api("DELETE", `/api/bots/${owner.id}`);
  await api("GET", designsPath(owner.id), undefined, 404);
  expect(existsSync(join(server.dataDir, "designs", owner.id))).toBe(false);
}, 120_000);

it("refuses to draw in a room and for work that came in from outside", async () => {
  const bot = await newBot("Hal");
  const { group } = await api("POST", "/api/groups", { name: "Studio", memberIds: [bot.id], setup: { bulletin: "" } }, 201);
  const member = group.memberIds[0];
  plan(member, [draw({ name: "Shared", code: HOME }, { expectError: true }), { internal: "/api/internal/designs", arguments: { action: "draw", name: "Shared", code: HOME }, expectError: true }]);
  await runControlDusk(["send-channel", "--channel", group.id, "--text", "Draw us a poster.", "--url", server.url]);
  await expect.poll(() => turnsOf(member).length, { timeout: 40_000 }).toBe(1);
  const [room] = turnsOf(member);
  expect(room.evidence[0].result.tools.map((tool: any) => tool.name)).not.toContain("draw_design");
  expect(answers(room)[1]).toContain("Drawing doesn't work in a room.");

  plan(bot.id, [draw({ name: "Lead", code: HOME }, { expectError: true }), { tool: "read_design", arguments: {}, expectError: true }]);
  const { credential } = await api("POST", "/api/webhooks", { name: "Leads", prompt: "Draw the lead.", botId: bot.id }, 201);
  expect((await fetch(credential.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lead: "Ada" }) })).status).toBe(202);
  await expect.poll(() => turnsOf(bot.id).length, { timeout: 40_000 }).toBe(1);
  for (const answer of answers(turnsOf(bot.id)[0])) expect(answer).toContain("aren't available for work that came in from outside");
  expect(await designsOf(bot)).toEqual([]);
}, 120_000);
