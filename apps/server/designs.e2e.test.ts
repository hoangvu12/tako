import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { DesignCardPayload } from "../../packages/shared/design/card.ts";
import { DUSK_ACTION_CARD } from "../../packages/shared/ask-first.ts";
import type { Design, DesignSummary } from "../../packages/shared/design/design.ts";
import { designAfter, type DesignChangedFrame, type DesignFrame } from "../../packages/shared/design/live.ts";
import { designFilePath, designPath, designPicturePath, designsPath } from "../../packages/shared/design/routes.ts";
import { runControlDusk } from "../../scripts/control-dusk.ts";
import { encodePng } from "../../scripts/testing/png.ts";
import { connectMcp } from "./testing/mounted-mcp.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";
import { openSse } from "./testing/sse.ts";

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
const designsOf = async (bot: Bot): Promise<DesignSummary[]> => (await api("GET", designsPath(bot.id))).designs;
const theDesign = async (bot: Bot): Promise<Design> => api("GET", designPath(bot.id, (await designsOf(bot))[0]!.id));
const pictured = (threadId: string, revision: number) => expect.poll(async () => (await cards(threadId)).at(-1)?.design.picture?.file, { timeout: 15_000 }).toMatch(new RegExp(`-${revision}\\.png$`));
const ended = (threadId: string) => expect.poll(async () => (await cards(threadId)).map((card) => card.design.state), { timeout: 15_000 }).not.toContain("working");

const pictureStatus = async (bot: Bot, file: string) => (await fetch(server.url + designPicturePath(bot.id, file), { headers: { origin: server.url } })).status;

async function whileLive<T>(bot: Bot, use: (live: { frames: () => DesignFrame[]; blocks: () => DesignChangedFrame[] }) => Promise<T>): Promise<T> {
  const live = await openSse(`${server.url}/api/events`);
  const frames = () => live.frames.filter((frame): frame is DesignFrame => String(frame.kind).startsWith("design.") && frame.botId === bot.id);
  try {
    return await use({ frames, blocks: () => frames().filter((frame): frame is DesignChangedFrame => frame.kind === "design.changed" && Boolean(frame.change)) });
  } finally {
    live.close();
  }
}
const follow = (design: Design, frames: readonly DesignChangedFrame[]) => frames.reduce<Design | null>((now, frame) => now && designAfter(now, frame), design);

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
  await ended(bot.threadId);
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
    failing(`const kept = [];\nfor (;;) kept.push(new Uint8Array(2 ** 20));`),
    failing(`Update(Get()[0].children[0].id, { fontWieght: 700 });`),
    draw({ name: "Empty", code: "return 1;" }, { expectError: true }),
    draw({ code: HOME }, { expectError: true }),
  ]);
  expect(errors[0]).toMatch(/^Nothing was changed\. Line 2: TypeError: cannot read property 'id' of undefined\nThat line: /);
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

it("shows an image attached to the chat and one from the bot's folder, also after both are gone", async () => {
  const bot = await newBot("Iris");
  const [attached, own] = [encodePng(30, 20, () => [255, 0, 0]), encodePng(20, 30, () => [0, 0, 255])];
  const upload = await fetch(`${server.url}/api/attachments`, { method: "POST", headers: { "content-type": "image/png", origin: server.url }, body: new Uint8Array(attached) });
  const { path } = await upload.json() as { path: string };
  const ownPath = join(server.dataDir, "workspaces", bot.id, "own.png");
  mkdirSync(dirname(ownPath), { recursive: true });
  writeFileSync(ownPath, own);
  const code = `Insert("canvas", { type: "frame", children: [${[path, ownPath].map((src) => `{ type: "image", src: ${JSON.stringify(src)} }`).join()}] });`;
  const [said] = await turn(bot, [draw({ name: "Photos", code })], `Draw this.\n<attached-image path="${path}" name="photo.png" />`);
  expect(said).toContain("is now at revision 1");
  const stranger = await newBot("Ivo");
  const [refused] = await turn(stranger, [draw({ name: "Stolen", code: `Insert("canvas", { type: "frame", children: [{ type: "image", src: ${JSON.stringify(ownPath)} }] });` }, { expectError: true })]);
  expect(refused).toContain("only files in your working folder or attached to this chat can be used");
  rmSync(path);
  rmSync(ownPath);

  const sources = Object.values((await theDesign(bot)).nodes).flatMap(({ src }) => (src ? [String(src)] : []));
  const served = await Promise.all(sources.map(async (file) => {
    const response = await fetch(server.url + designFilePath(bot.id, file), { headers: { origin: server.url } });
    return { type: response.headers.get("content-type"), bytes: Buffer.from(await response.arrayBuffer()) };
  }));
  expect(served).toEqual([{ type: "image/png", bytes: attached }, { type: "image/png", bytes: own }]);
  await pictured(bot.threadId, 1);
  expect((await fetch(server.url + designFilePath(stranger.id, sources[0]!), { headers: { origin: server.url } })).status).toBe(404);
});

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
    { tool: "delete_design", arguments: { design: design.id }, expectError: true },
    { tool: "read_design", arguments: {} },
  ]);
  for (const refusal of [said[0], said[2]]) expect(refusal).toContain(`You have no Design with the id "${design.id}".`);
  expect(said[1]).toContain(`You have no Design with the id or name "${design.id}".`);
  expect(said[3]).toBe("You have no Designs yet.");
  expect(await theDesign(owner)).toEqual(design);
  await api("GET", designPath(other.id, design.id), undefined, 404);

  await pictured(owner.threadId, 1);
  expect(existsSync(join(server.dataDir, "designs", owner.id))).toBe(true);
  await api("DELETE", `/api/bots/${owner.id}`);
  await api("GET", designsPath(owner.id), undefined, 404);
  expect(existsSync(join(server.dataDir, "designs", owner.id))).toBe(false);
}, 120_000);

it("refuses to draw and to delete in a room and for work that came in from outside", async () => {
  const bot = await newBot("Hal");
  const { group } = await api("POST", "/api/groups", { name: "Studio", memberIds: [bot.id], setup: { bulletin: "" } }, 201);
  const member = group.memberIds[0];
  plan(member, [draw({ name: "Shared", code: HOME }, { expectError: true }), ...["draw", "delete"].map((action) => ({ internal: "/api/internal/designs", arguments: { action, name: "Shared", code: HOME }, expectError: true }))]);
  await runControlDusk(["send-channel", "--channel", group.id, "--text", "Draw us a poster.", "--url", server.url]);
  await expect.poll(() => turnsOf(member).length, { timeout: 40_000 }).toBe(1);
  const [room] = turnsOf(member);
  expect(room.evidence[0].result.tools.map((tool: any) => tool.name)).not.toContain("draw_design");
  for (const refusal of answers(room).slice(1)) expect(refusal).toContain("Drawing doesn't work in a room.");

  plan(bot.id, [draw({ name: "Lead", code: HOME }, { expectError: true }), { tool: "read_design", arguments: {}, expectError: true }, { tool: "delete_design", arguments: { design: "dsg_00000000" }, expectError: true }]);
  const { credential } = await api("POST", "/api/webhooks", { name: "Leads", prompt: "Draw the lead.", botId: bot.id }, 201);
  expect((await fetch(credential.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lead: "Ada" }) })).status).toBe(202);
  await expect.poll(() => turnsOf(bot.id).length, { timeout: 40_000 }).toBe(1);
  for (const answer of answers(turnsOf(bot.id)[0])) expect(answer).toContain("aren't available for work that came in from outside");
  expect(await designsOf(bot)).toEqual([]);
}, 120_000);

it("sends one live event for each block that landed, with what it drew in order, and none for one that failed or changed nothing", async () => {
  const bot = await newBot("Ida");
  await whileLive(bot, async ({ blocks }) => {
    const [, , , read] = await turn(bot, [
      draw({ name: "Shop app", code: `${CART} ${HOME}` }, KEEP_ID),
      draw({ design: "{{design}}", code: `${CART} throw new Error("no");` }, { expectError: true }),
      draw({ design: "{{design}}", code: `return Get();` }),
      { tool: "read_design", arguments: { design: "{{design}}" } },
      draw({ design: "{{design}}", code: `const [home, cart] = Get(); Update(home.children[0].id, { text: "Corner shop" }); Delete(cart.id);` }),
    ]);
    expect(read!.split("\n").slice(1).map((line) => (JSON.parse(line) as { name: string }).name)).toEqual(["Home", "Cart"]);
    const design = await theDesign(bot);
    await expect.poll(() => blocks().map((frame) => frame.design.revision)).toEqual([1, 2]);
    const [first, second] = blocks() as [DesignChangedFrame, DesignChangedFrame];
    expect(first).toMatchObject({ botId: bot.id, design: { id: design.id, name: "Shop app", screens: 2 }, by: { threadId: bot.threadId } });
    expect(Object.values(first.change!.nodes).map((node) => node!.name)).toEqual(["Cart", "Home", "Title"]);
    const [cart, home] = first.change!.screens!;
    const title = design.nodes[home!]!.children![0]!;
    expect(second.design).toMatchObject({ revision: 2, updatedAt: design.updatedAt, screens: 1 });
    expect(Object.entries(second.change!.nodes)).toEqual([[title, design.nodes[title]], [cart, null]]);
    expect(second.change!.screens).toEqual([home]);
  });
}, 120_000);

it("lets an app that has the Design keep up with a long job, and tells it when it missed something", async () => {
  const bot = await newBot("Jo");
  await whileLive(bot, async ({ blocks }) => {
    const open = await openTurn(bot, [draw({ name: "Shop app", code: `${CART} ${HOME}` })], "long-job");
    const opened = await theDesign(bot);
    const said = await withTools(async (drawNow) => {
      const answers: string[] = [];
      for (const args of [
        { code: `const [home, cart] = Get(); for (let row = 0; row < 40; row++) Insert(cart.id, { type: "frame", name: "Row " + row, padding: 8, children: [{ type: "text", text: "Item " + row }, { type: "text", text: row + " euro" }] }); Update(home.id, { background: "#fafafa" });` },
        { code: `const [home, cart] = Get(); Move(cart.children[3].id, home.id, 0); Move(home.id, "canvas", 0); Move(cart.children[5].children[1].id, cart.children[6].id, 0);` },
        { code: `const [home, cart] = Get(); for (const row of cart.children.slice(10, 20)) Delete(row.id); Delete(Insert(home.id, { type: "text", text: "Soon" })); Update(home.children[1].id, { text: "Corner shop", color: "red" });` },
        { code: `Insert(Get()[0].id, { type: "text", text: "Lost" }); Update("nothing", {});` },
        { code: `return 1;`, name: "Corner shop" },
        { code: `const [, cart] = Get(); Update(cart.id, { background: null, height: null, name: "Basket" }); Move(cart.children[0].id, "canvas");` },
      ]) answers.push(await drawNow({ design: opened.id, ...args }));
      return answers;
    });
    expect(said.map((answer) => /is now at revision (\d+)/.exec(answer)?.[1] ?? answer)).toEqual(["2", "3", "4", expect.stringContaining("Nothing was changed."), "5", "6"]);
    await api("PATCH", designPath(bot.id, opened.id), { name: "Grocer" });
    await withTools((drawNow) => drawNow({ design: opened.id, code: `Delete(Get()[2].id);` }));
    await open.finish();

    const design = await theDesign(bot);
    expect(design).toMatchObject({ name: "Grocer", revision: 8 });
    await expect.poll(() => blocks().length).toBe(8);
    expect(follow(opened, blocks())).toEqual(design);
    for (const old of blocks()) expect(designAfter(design, old)).toBe(design);
    for (const missed of blocks().slice(1, -1)) expect(follow(opened, blocks().filter((frame) => frame !== missed))).toBeNull();
  });
}, 120_000);

it("keeps an app up with Shared parts and named values, reads them back, and gives them to a copy", async () => {
  const [bot, other] = [await newBot("Kit"), await newBot("Lee")];
  await whileLive(bot, async ({ blocks }) => {
    const open = await openTurn(bot, [draw({ name: "Shop app", code: `${HOME.replace("return ", "")} ${CART}` })], "shared-parts");
    const opened = await theDesign(bot);
    const [, , shown, tooEarly] = await withTools(async (drawNow) => {
      const answers: string[] = [];
      for (const code of [
        `SetVariables({ "--accent": "#e4572e" }); Insert("parts", { type: "frame", name: "Button", background: "var(--accent)", children: [{ type: "text", name: "Label", text: "Add" }] });
          for (const { id } of Get()) Insert(id, { type: "part", part: "Button", changes: { Label: { text: "Buy" } } });`,
        `SetVariables({ "--accent": "#15803d" }); Update(Get("parts")[0].id, { borderRadius: 8 });`,
        `return Get()[1].children[0];`,
        `Delete(Get("parts")[0].id);`,
      ]) answers.push(await drawNow({ design: opened.id, code }));
      return answers;
    });
    await open.finish();
    const design = await theDesign(bot), [placement] = design.nodes[design.screens[1]!]!.children!;
    expect(JSON.parse(/Returned: (.*)/.exec(shown!)![1]!)).toEqual({ id: placement, type: "part", part: "Button", changes: { Label: { text: "Buy" } } });
    expect(tooEarly).toMatch(/Nothing was changed\..*Shared part that is still placed: \w+ in "Home" \(\w+\) and \w+ in "Cart"/s);
    expect(blocks().map(({ design: { revision } }) => revision)).toEqual([1, 2, 3]);
    expect(follow(opened, blocks())).toEqual(design);
    expect(design).toMatchObject({ variables: { "--accent": "#15803d" }, parts: [expect.any(String)] });

    const label = `${placement}-${design.nodes[design.parts![0]!]!.children![0]}`;
    const [whole, part, sizes, onNoScreen, copied] = await turn(other, [
      { tool: "read_design", arguments: { bot: "Kit", design: design.id } },
      { tool: "read_design", arguments: { bot: "Kit", design: design.id, node: label } },
      { tool: "read_design", arguments: { bot: "Kit", design: design.id, node: placement, show: "sizes" } },
      { tool: "read_design", arguments: { bot: "Kit", design: design.id, node: design.parts![0], show: "sizes" }, expectError: true },
      draw({ copy: design.id, code: `SetVariables({ "--accent": "blue" }); return Get("parts").map((part) => part.name);` }),
    ]);
    const lines = whole!.split("\n").slice(2, -1);
    expect(lines).toEqual([`variables: {"--accent":"#15803d"}`, "parts:", expect.stringContaining(`"name":"Button"`), "canvas:", expect.stringContaining(`"name":"Home"`), expect.stringContaining(`"name":"Cart"`)]);
    expect(JSON.parse(part!.split("\n")[2]!)).toEqual({ id: label, type: "text", name: "Label", text: "Buy" });
    expect(sizes).toContain(`${label} text "Label" "Buy"`);
    expect(onNoScreen).toContain(`${design.parts![0]} is in a Shared part, which lies nowhere on the Canvas.`);
    expect(copied).toContain(`Returned: ["Button"]`);
    expect(await theDesign(other)).toMatchObject({ variables: { "--accent": "blue" }, parts: design.parts });
    expect(await theDesign(bot)).toEqual(design);
  });
}, 120_000);

it("tells an app to fetch the Design again after a block that changed more than an event carries", async () => {
  const bot = await newBot("Kim");
  await whileLive(bot, async ({ frames, blocks }) => {
    const open = await openTurn(bot, [draw({ name: "Long page", code: HOME })], "big-block");
    const opened = await theDesign(bot);
    await withTools((drawNow) => drawNow({ design: opened.id, code: `Insert("canvas", { type: "frame", children: Array.from({ length: 4000 }, () => ({ type: "text", text: "x".repeat(80) })) });` }));
    const fetched = await theDesign(bot);
    await withTools((drawNow) => drawNow({ design: opened.id, code: CART }));
    await open.finish();
    await expect.poll(() => blocks().map((frame) => frame.design.revision)).toEqual([1, 3]);
    const big = frames().find((frame): frame is DesignChangedFrame => frame.kind === "design.changed" && frame.design.revision === 2)!;
    expect(designAfter(opened, big)).toBeNull();
    expect(follow(fetched, [big, ...blocks()])).toEqual(await theDesign(bot));
  });
}, 120_000);

it("shows a name the person gave a Design in the list, on its cards and to the bot, also while a block runs", async () => {
  const bot = await newBot("Lou");
  await turn(bot, [draw({ name: "Draft", code: HOME })]);
  await pictured(bot.threadId, 1);
  const { id } = await theDesign(bot);
  await whileLive(bot, async ({ blocks }) => {
    const open = await openTurn(bot, [draw({ design: id, code: CART })], "renamed");
    const slow = withTools((drawNow) => drawNow({ design: id, code: `const until = Date.now() + 1500; while (Date.now() < until); ${CART.replace("490", "980")}` }));
    await new Promise((resolve) => setTimeout(resolve, 500));
    const renamed = await api("PATCH", designPath(bot.id, id), { name: "  Corner\n shop " });
    expect(await slow).toBe(`"Draft" (${id}) is now at revision 3.`);
    expect(renamed).toMatchObject({ id, name: "Corner shop", revision: 4, screens: 3 });
    expect(await designsOf(bot)).toEqual([renamed]);
    expect((await cards(bot.threadId)).map(({ text, design }) => [text, design.name])).toEqual([["[Design] Corner shop: Home", "Corner shop"], ["[Design] Corner shop: Cart, Cart", "Corner shop"]]);
    await expect.poll(() => blocks().at(-1)).toEqual({ kind: "design.changed", botId: bot.id, design: renamed, change: { nodes: {} }, seq: expect.any(Number) });
    await open.finish();
  });
  await pictured(bot.threadId, 3);
  await ended(bot.threadId);
  expect((await cards(bot.threadId)).map(({ design }) => [design.name, design.state])).toEqual([["Corner shop", "done"], ["Corner shop", "done"]]);
  expect((await turn(bot, [{ tool: "read_design", arguments: {} }]))[0]).toContain(`${id} | Corner shop | 3 Screens | revision 4 |`);

  await api("PATCH", designPath(bot.id, id), { name: " " }, 400);
  await api("PATCH", designPath(bot.id, id), { name: "x".repeat(121) }, 400);
  await api("PATCH", designPath(bot.id, "dsg_00000000"), { name: "Gone" }, 404);
  expect((await theDesign(bot)).name).toBe("Corner shop");
}, 120_000);

it("deletes a Design for the person, also while a block runs, and leaves its cards their picture", async () => {
  const bot = await newBot("Max");
  await turn(bot, [draw({ name: "Old", code: HOME })]);
  await pictured(bot.threadId, 1);
  const { id } = await theDesign(bot);
  await whileLive(bot, async ({ frames }) => {
    const open = await openTurn(bot, [], "deleted");
    const slow = withTools((drawNow) => drawNow({ design: id, code: `const until = Date.now() + 1500; while (Date.now() < until); ${CART}` }));
    await new Promise((resolve) => setTimeout(resolve, 500));
    await api("DELETE", designPath(bot.id, id));
    expect(await slow).toContain("is now at revision 2.");
    await expect.poll(() => frames().at(-1)).toMatchObject({ kind: "design.deleted", botId: bot.id, designId: id });
    await open.finish();
  });
  expect(await designsOf(bot)).toEqual([]);
  await api("GET", designPath(bot.id, id), undefined, 404);
  await api("DELETE", designPath(bot.id, id), undefined, 404);
  expect((await turn(bot, [draw({ design: id, code: CART }, { expectError: true })]))[0]).toContain(`You have no Design with the id "${id}".`);
  const [first] = await cards(bot.threadId);
  expect(first).toMatchObject({ text: "[Design] Old: Home", design: { state: "done" } });
  expect(await pictureStatus(bot, first!.design.picture!.file)).toBe(200);
}, 120_000);

it("deletes a Design for the bot once the person allows it", async () => {
  const bot = await newBot("Ned");
  await turn(bot, [draw({ name: "Old", code: HOME })]);
  await expect.poll(async () => (await designsOf(bot))[0]!.picture?.file, { timeout: 15_000 }).toBeTruthy();
  const { id } = await theDesign(bot);
  await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "ask", applyToAllThreads: true });
  const answering = async (behavior: "allow" | "deny") => {
    const turnEnd = turn(bot, [{ tool: "delete_design", arguments: { design: id }, expectError: behavior === "deny" }]);
    const openCard = async () => (await api("GET", `/api/threads/${bot.threadId}/messages`)).messages.map((message: any) => message.card).find((card: any) => card?.tool === DUSK_ACTION_CARD && !card.answered);
    await expect.poll(openCard, { timeout: 40_000 }).toMatchObject({ title: "Delete a Design", subtitle: expect.stringContaining('"Old", 1 Screen') });
    expect(await designsOf(bot)).toHaveLength(1);
    await api("POST", `/api/threads/${bot.threadId}/respond`, { requestId: (await openCard()).requestId, behavior });
    return (await turnEnd)[0];
  };
  await whileLive(bot, async ({ frames }) => {
    expect(await answering("deny")).toContain("The person did not allow this, so nothing changed.");
    expect(await designsOf(bot)).toHaveLength(1);
    expect(frames()).toEqual([]);
    expect(await answering("allow")).toBe('"Old" is deleted. Its cards in the chat keep their pictures.');
    expect(await designsOf(bot)).toEqual([]);
    await expect.poll(frames).toMatchObject([{ kind: "design.deleted", botId: bot.id, designId: id }]);
  });
}, 120_000);

it("lists each Design with a picture made when a job ends, and keeps it over the next job and a restart", async () => {
  const bot = await newBot("Ola");
  await whileLive(bot, async ({ frames }) => {
    const first = await openTurn(bot, [draw({ name: "Shop app", code: HOME })], "first-job");
    expect((await designsOf(bot))[0]).not.toHaveProperty("picture");
    await first.finish();
    await expect.poll(async () => (await designsOf(bot))[0]!.picture?.file, { timeout: 15_000 }).toMatch(/-1\.png$/);
    await expect.poll(async () => frames().at(-1)).toMatchObject({ kind: "design.changed", design: (await designsOf(bot))[0] });
  });
  const [before] = await designsOf(bot);
  expect(await pictureStatus(bot, before!.picture!.file)).toBe(200);

  const second = await openTurn(bot, [draw({ design: before!.id, code: CART })], "second-job");
  expect((await designsOf(bot))[0]).toMatchObject({ revision: 2, screens: 2, picture: before!.picture });
  await second.finish();
  await expect.poll(async () => (await designsOf(bot))[0]!.picture?.file, { timeout: 15_000 }).toMatch(/-2\.png$/);
  expect(await pictureStatus(bot, before!.picture!.file)).toBe(404);

  const listed = await designsOf(bot);
  await server.stop();
  await server.start();
  expect(await designsOf(bot)).toEqual(listed);
}, 120_000);
