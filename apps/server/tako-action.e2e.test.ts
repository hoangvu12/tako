import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { TAKO_ACTION_CARD } from "../../packages/shared/ask-first.ts";
import { runControlTako } from "../../scripts/control-tako.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { setMode } from "./testing/permission-mode.ts";
import { alwaysAllowBotsOn } from "./testing/your-computer.ts";

const KEY = "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAAfake\n-----END OPENSSH PRIVATE KEY-----";
const homeOutsideBefore = process.env.TAKO_VERIFY_HOME_OUTSIDE;

let linked: LinkedServers;
let laptopC: LinkedServer;
let serverA: LinkedServer;
let takoBot: { id: string; threadId: string };
let scout: { id: string; threadId: string };

type Card = { tool?: string; title: string; subtitle: string; requestId: string; answered?: string };

async function api(server: LinkedServer, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
const ownBots = async (server: LinkedServer) => (await api(server, "GET", "/api/bots?messages=0", undefined, { "x-tako-own-only": "1" })).body.bots as Array<{ id: string; name: string; threadId: string; defaultBot?: unknown; tasks?: Array<{ threadId: string; title: string }> }>;
const computers = async () => ((await api(serverA, "GET", "/api/computers")).body.computers as Array<{ name: string }>).map((one) => one.name);
const openCard = async () => ((await api(serverA, "GET", `/api/threads/${takoBot.threadId}/messages?limit=200`)).body.messages as Array<{ card?: Card }>)
  .map((message) => message.card).find((card) => card?.tool === TAKO_ACTION_CARD && !card.answered);

function png(side: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]), framed = Buffer.alloc(body.length + 8);
    framed.writeUInt32BE(data.length, 0); body.copy(framed, 4); framed.writeUInt32BE(crc32(body), body.length + 4);
    return framed;
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(side, 0); header.writeUInt32BE(side, 4); header[8] = 8;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.alloc((side + 1) * side))), chunk("IEND", Buffer.alloc(0))]);
}

async function takoBotTurn(key: string, steps: unknown[], says = "over to you."): Promise<string[]> {
  writeFileSync(serverA.planPath, JSON.stringify({ [takoBot.id]: { script: [{ key, match: [key], steps, reply: `${key} done.`, timeoutMs: 90_000 }] } }));
  const sent = await api(serverA, "POST", `/api/bots/${takoBot.id}/messages`, { text: `${key}: ${says}`, threadId: takoBot.threadId });
  expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
  const evidence = `${serverA.planPath}.evidence.jsonl`;
  const turn = () => existsSync(evidence)
    ? readFileSync(evidence, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)).find((entry) => entry.planKey === key) : undefined;
  await expect.poll(() => turn() !== undefined, { timeout: 90_000 }).toBe(true);
  await runControlTako(["wait", "--bot", takoBot.id, "--task", takoBot.threadId, "--timeout", "60", "--url", serverA.url]);
  return turn().evidence.filter((entry: any) => entry?.step).map((entry: any) => String(entry.response.result?.content?.[0]?.text ?? entry.response.error?.message ?? ""));
}

beforeAll(async () => {
  process.env.TAKO_VERIFY_HOME_OUTSIDE = "1";
  linked = await launchLinkedServers(["desktop-d", "laptop-c", "server-a"], { scripted: true });
  await alwaysAllowBotsOn(linked.servers);
  [, laptopC, serverA] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
  expect((await api(serverA, "PUT", "/api/home", { home: serverA.id })).status).toBe(200);
  scout = (await api(laptopC, "POST", "/api/bots", { name: "Scout" })).body.bot;
  takoBot = (await ownBots(serverA)).find((bot) => bot.defaultBot)!;
  await setMode(serverA.url, "supervised");
  await vi.waitFor(async () => {
    if (!(await api(serverA, "GET", "/api/bots?messages=0")).body.bots.some((bot: { id: string }) => bot.id === scout.id)) throw new Error("Scout is not listed on Home yet");
  }, { timeout: 20_000, interval: 100 });
}, 120_000);

afterAll(async () => {
  await linked?.close();
  if (homeOutsideBefore === undefined) delete process.env.TAKO_VERIFY_HOME_OUTSIDE;
  else process.env.TAKO_VERIFY_HOME_OUTSIDE = homeOutsideBefore;
}, 60_000);

describe("tako_action", () => {
  it("leaves off the to-do list what the person removed when a bot adds it again, until the person asked for it", async () => {
    const { id } = (await api(serverA, "POST", "/api/to-do", { name: "Newsletter offer" })).body;
    await api(serverA, "DELETE", `/api/to-do/${id}`);
    const [refused] = await takoBotTurn("T54-REMOVED", [{ tool: "tako_action", arguments: { action: "to-do.add", input: { name: "Newsletter offer" } }, expectError: true }]);
    expect(refused).toContain(id);
    expect((await api(serverA, "GET", "/api/to-do")).body.items).toEqual([]);
    expect((await api(serverA, "GET", "/api/to-do/archive?q=offer%20newsletter")).body.items).toMatchObject([{ id }]);
    expect((await api(serverA, "GET", "/api/to-do/archive?q=invoice")).body.items).toEqual([]);
    await takoBotTurn("T54-ASKED", [{ tool: "tako_action", arguments: { action: "to-do.change", input: { id, state: "to-do" } } }]);
    expect((await api(serverA, "GET", "/api/to-do")).body.items).toMatchObject([{ id, name: "Newsletter offer" }]);
  }, 120_000);

  it("is refused adding an SSH computer, which takes a secret, and told where the person does it", async () => {
    const [found, refused] = await takoBotTurn("T30-SSH", [
      { tool: "tako_action", arguments: { search: "add ssh computer" } },
      { tool: "tako_action", arguments: { action: "computer-host.add-ssh", input: { kind: "ssh", name: "Build box", address: "me@10.0.0.9", login: "key", secret: KEY } }, expectError: true },
    ]);
    expect(found).toContain("computer-host.add-ssh: Add an SSH computer (the person's to do, in [Settings › Computer](tako://settings/add-computer), then Add a computer");
    expect(refused).toContain("is the person's to do, never a bot's");
    expect(refused).toContain("[Settings › Computer](tako://settings/add-computer), then Add a computer");
    expect(await openCard()).toBeUndefined();
    expect(await computers()).not.toContain("Build box");
  }, 120_000);

  it("finds a place by the app's words in the person's language", async () => {
    expect((await api(serverA, "PATCH", "/api/config", { language: "de" })).status).toBe(200);
    const [found] = await takoBotTurn("T30-PLACE", [{ tool: "tako_action", arguments: { search: "add login" } }]);
    expect((await api(serverA, "PATCH", "/api/config", { language: "en" })).status).toBe(200);
    expect(found).toMatch(/Place: \[Einstellungen › [^\]]+\]\(tako:\/\/settings\/add-login\)/);
  }, 120_000);

  it("turns a bot's browser on only after the person approves the card naming that bot", async () => {
    expect((await api(laptopC, "PATCH", `/api/bots/${scout.id}`, { browser: false })).status).toBe(200);
    const turn = takoBotTurn("T30-BROWSER-ON", [
      { tool: "tako_action", arguments: { action: "bot.set-browser", input: { id: scout.id, browser: true } } },
    ]);
    await expect.poll(openCard, { timeout: 60_000 }).toBeDefined();
    const card = (await openCard())!;
    expect(card.subtitle).toMatch(/^Scout\n.*Off → On$/u);
    expect(card.subtitle).not.toContain(scout.id);
    expect((await api(serverA, "POST", `/api/threads/${takoBot.threadId}/respond`, { requestId: card.requestId, behavior: "allow" }, { "sec-fetch-site": "same-origin", origin: serverA.url })).status).toBeLessThan(300);
    await turn;
    expect((await ownBots(laptopC)).find((bot) => bot.id === scout.id)).toMatchObject({ browser: true });
  }, 120_000);

  it("shows what the main bot leaves behind on the card that asks to change Home, and changes nothing when the person says no", async () => {
    expect((await api(serverA, "POST", "/api/webhooks", { name: "Garden", prompt: "Read it.", botId: takoBot.id })).status).toBeLessThan(300);
    const turn = takoBotTurn("T30-HOME", [{ tool: "tako_action", arguments: { action: "home.set", input: { home: laptopC.id } }, expectError: true }]);
    await expect.poll(openCard, { timeout: 60_000 }).toBeDefined();
    const card = (await openCard())!;
    expect(card.subtitle).toContain("server-a → laptop-c");
    expect(card.subtitle).toMatch(/Webhooks \(.*Garden/u);
    expect((await api(serverA, "POST", `/api/threads/${takoBot.threadId}/respond`, { requestId: card.requestId, behavior: "deny" })).status).toBeLessThan(300);
    expect((await turn)[0]).toContain("did not allow this");
    expect((await api(serverA, "GET", "/api/home")).body.home).toBe(serverA.id);
  }, 120_000);

  it("asks before it cleans up storage, and cleans nothing when the person says no", async () => {
    const turn = takoBotTurn("T40-STORAGE", [{ tool: "tako_action", arguments: { action: "storage.clean", input: {} }, expectError: true }]);
    await expect.poll(openCard, { timeout: 60_000 }).toBeDefined();
    expect((await api(serverA, "POST", `/api/threads/${takoBot.threadId}/respond`, { requestId: (await openCard())!.requestId, behavior: "deny" })).status).toBeLessThan(300);
    expect((await turn)[0]).toContain("did not allow this");
  }, 120_000);

  it("renames a thread on another Device at once, with no card", async () => {
    const threadId: string = (await api(laptopC, "POST", `/api/bots/${scout.id}/tasks`, { title: "Draft" })).body.task.threadId;
    const [renamed] = await takoBotTurn("T30-RENAME", [
      { tool: "tako_action", arguments: { action: "thread.set-title", input: { id: scout.id, threadId, title: "Launch plan" } } },
    ]);
    expect(renamed).toContain("Rename a thread: done.");
    expect((await ownBots(laptopC)).find((bot) => bot.id === scout.id)!.tasks!.find((task) => task.threadId === threadId)!.title).toBe("Launch plan");
    expect(await openCard()).toBeUndefined();
  }, 120_000);

  it("changes a bot that lives on another Device", async () => {
    await takoBotTurn("T30-BOT", [
      { tool: "tako_action", arguments: { action: "bot.set-color", input: { id: scout.id, color: "teal" } } },
    ]);
    expect((await ownBots(laptopC)).find((bot) => bot.id === scout.id)).toMatchObject({ color: "teal" });
    expect((await ownBots(serverA)).some((bot) => bot.id === scout.id)).toBe(false);
  }, 120_000);

  it("moves another bot to a sidebar section in the middle of its own turn", async () => {
    const porter: { id: string } = (await api(serverA, "POST", "/api/bots", { name: "Porter" })).body.bot;
    await takoBotTurn("T30-SECTION", [
      { tool: "tako_action", arguments: { action: "bot.set-section", input: { id: porter.id, section: "Helper" } } },
    ]);
    expect((await ownBots(serverA)).find((bot) => bot.id === porter.id)).toMatchObject({ section: "Helper" });
    expect(await openCard()).toBeUndefined();
  }, 120_000);

  it("turns a bot's browser off at once, with no card", async () => {
    await takoBotTurn("T30-BROWSER-OFF", [
      { tool: "tako_action", arguments: { action: "bot.set-browser", input: { id: scout.id, browser: false } } },
    ]);
    expect((await ownBots(laptopC)).find((bot) => bot.id === scout.id)).toMatchObject({ browser: false });
    expect(await openCard()).toBeUndefined();
  }, 120_000);

  it("is refused answering an approval card, and told where the person does it", async () => {
    const [refused] = await takoBotTurn("T30-CARD", [
      { tool: "tako_action", arguments: { action: "card.respond", input: { id: takoBot.threadId, requestId: "abcdefghijklmnop", behavior: "allow" } }, expectError: true },
    ]);
    expect(refused).toContain("is the person's to do, never a bot's");
    expect(refused).toContain("Approval card in the chat");
  }, 120_000);

  it("calls a POST route that takes only JSON with its method, content type and body", async () => {
    const plain = await fetch(`${serverA.url}/api/local-computer/interrupt`, { method: "POST" });
    expect(plain.status).toBe(415);
    const [stopped] = await takoBotTurn("T30-JSON", [
      { tool: "tako_action", arguments: { action: "local-computer.interrupt", input: {} } },
    ]);
    expect(stopped).toContain("Stop every bot using this computer: done.\n{\"ok\":true}");
  }, 120_000);

  describe("sets a bot's avatar", () => {
    const pictureOf = async (server: LinkedServer, id: string) => {
      const bot = (await ownBots(server)).find((one) => one.id === id) as { avatarUrl?: string | null; avatarCrop?: string } | undefined;
      return { crop: bot?.avatarCrop, bytes: bot?.avatarUrl ? Buffer.from(await (await fetch(`${server.url}${bot.avatarUrl}`)).arrayBuffer()) : null };
    };
    const setAvatar = (input: Record<string, unknown>, refused?: true) => ({ tool: "tako_action", arguments: { action: "bot.set-avatar", input }, ...(refused ? { expectError: true } : {}) });
    const inFolder = (name: string, bytes: Buffer) => {
      const folder = join(serverA.dataDir, "workspaces", takoBot.id);
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, name), bytes);
      return join(folder, name);
    };
    const newBot = async (name: string): Promise<string> => (await api(serverA, "POST", "/api/bots", { name })).body.bot.id;

    it("from an image file it has, for a bot here and one on another Device", async () => {
      const here = await newBot("Painter"), picture = png(96), path = inFolder("face.png", picture);
      await takoBotTurn("T44-FILE", [setAvatar({ id: here, imagePath: "face.png" }), setAvatar({ id: scout.id, imagePath: path, avatarCrop: "rounded" })]);
      expect(await pictureOf(serverA, here)).toEqual({ crop: "circle", bytes: picture });
      expect(await pictureOf(laptopC, scout.id)).toEqual({ crop: "rounded", bytes: picture });
      expect(await openCard()).toBeUndefined();
    }, 120_000);

    it("from the newest picture the person sent", async () => {
      const here = await newBot("Sitter"), picture = png(80);
      const [older, newer] = await Promise.all([png(72), picture].map(async (bytes) =>
        (await (await fetch(`${serverA.url}/api/attachments`, { method: "POST", headers: { "content-type": "image/png" }, body: new Uint8Array(bytes) })).json() as { path: string }).path));
      await takoBotTurn("T44-SENT", [setAvatar({ id: here, lastChatImage: true })], `use the last one.\n\n<attached-image path="${older}" />\n<attached-image path="${newer}" />`);
      expect(await pictureOf(serverA, here)).toEqual({ crop: "circle", bytes: picture });
    }, 120_000);

    it("never from a file that is no picture, one too small, or one outside its folder", async () => {
      const here = await newBot("Plain");
      inFolder("notes.png", Buffer.from("Not a picture."));
      inFolder("dot.png", png(8));
      writeFileSync(join(serverA.dataDir, "outside.png"), png(96));
      const answers = await takoBotTurn("T44-REFUSED", ["notes.png", "dot.png", join(serverA.dataDir, "outside.png")].map((imagePath) => setAvatar({ id: here, imagePath }, true)));
      expect(answers).toEqual([expect.stringContaining("not a PNG, JPEG, GIF or WebP picture"), expect.stringContaining("this one is 8 by 8"), expect.stringContaining("Copy it into your working folder")]);
      expect(await pictureOf(serverA, here)).toMatchObject({ bytes: null });
    }, 120_000);
  });

  it("gives each route the fields it reads", async () => {
    const own = (method: string, path: string, body?: unknown) => api(serverA, method, path, body);
    const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const clerk: { id: string; threadId: string } = (await own("POST", "/api/bots", { name: "Clerk", settings: { soul: "Write plainly." } })).body.bot;
    await own("PATCH", `/api/bots/${clerk.id}`, { soul: "Write at length." });
    await own("POST", "/api/bots", { name: "Desk lead", section: "Desk" });
    const { rows, revision } = (await own("GET", `/api/bots/${clerk.id}/history`)).body as { rows: Array<{ id: string; field: string }>; revision: string };
    const hook = (await own("POST", "/api/webhooks", { name: "Orders", prompt: "Read it.", botId: clerk.id })).body.webhook.id;
    const routine = (await own("POST", "/api/routines", { name: "Tidy", prompt: "Tidy up.", botId: clerk.id, enabled: false, schedule: { type: "daily", time: "09:00", weekdays: [1] } })).body.routine.id;
    const template = (await own("POST", "/api/teams/export", { botIds: [clerk.id] })).body;
    await setMode(serverA.url, "full");

    const calls: Array<[action: string, input: Record<string, unknown>, answers: RegExp]> = [
      ["bot.soul-discard-file", { id: clerk.id, expectedRevision: revision, fileText: "Something else." }, /SOUL\.md changed since you read it/],
      ["bot.history-rollback", { botId: clerk.id, id: rows.find((row) => row.field === "soul")!.id, expectedRevision: revision }, /done\./],
      ["bot.create", { name: "Ada", soul: "Be brief." }, /done\./],
      ["section.set-members", { section: "Desk", addBotIds: [clerk.id] }, /done\./],
      ["webhook.create", { name: "Parcels", prompt: "Track it.", botId: clerk.id, maxPendingRuns: 7 }, /"prompt":"Track it\."[\s\S]*"maxPendingRuns":7/],
      ["webhook.set-signing", { id: hook, scheme: "github" }, /"signingSecret":"/],
      ["webhook.for-routine", { routineId: routine, botId: clerk.id, name: "Tidy" }, new RegExp(`"routineId":"${routine}"`)],
      ["messenger.allow", { botId: clerk.id, platform: "telegram", id: "12345" }, /has no Telegram bot connected/],
      ["mcp.import", { json: JSON.stringify({ mcpServers: { "from-json": { command: "true" } } }) }, /done\./],
      ["mcp.add", { name: "clerks-own", command: "true", bot: clerk.id }, /done\./],
      ["cli.test", { cli: "/nowhere/claude" }, /nowhere/],
      ["ui.set", { name: "tako-chat-width", value: "wide" }, /Standard → Wide/],
      ["today", { since: Date.now() - 3_600_000 }, /"minutesSaved"/],
      ["attachment.upload", { type: "image/png", base64: PIXEL }, /\.png"/],
      ["team.import-file", { mode: "add", document: template }, /done\.[\s\S]*"bots":\[/],
      ["team.import-project", { mode: "project", cwd: serverA.dataDir, document: template }, /done\.[\s\S]*"bots":\[/],
    ];
    const answers = await takoBotTurn("T30-FIELDS", calls.map(([action, input]) => ({ tool: "tako_action", arguments: { action, input }, anyOutcome: true })));
    expect(answers.map((answer, index) => `${calls[index]![0]}: ${answer}`)).toEqual(calls.map(([action, , wanted]) => expect.stringMatching(new RegExp(`^${action}: [\\s\\S]*(?:${wanted.source})`))));

    const soulOf = async (id: string) => (await own("GET", `/api/bots/${id}/soul`)).body.soul;
    const bots = await ownBots(serverA) as Array<{ id: string; name: string; section?: string }>;
    expect(await soulOf(clerk.id)).toBe("Write plainly.");
    expect(await soulOf(bots.find((bot) => bot.name === "Ada")!.id)).toBe("Be brief.");
    expect(bots.find((bot) => bot.id === clerk.id)).toMatchObject({ section: "Desk" });
    await setMode(serverA.url, "supervised");
  }, 180_000);

  it("changes Home with no card at Full access", async () => {
    await setMode(serverA.url, "full");
    await takoBotTurn("T30-HOME-FULL", [{ tool: "tako_action", arguments: { action: "home.set", input: { home: laptopC.id } }, anyOutcome: true }]);
    expect(await openCard()).toBeUndefined();
    await expect.poll(async () => (await api(serverA, "GET", "/api/home")).body.home, { timeout: 60_000 }).toBe(laptopC.id);
  }, 120_000);
});
