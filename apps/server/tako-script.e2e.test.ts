import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it } from "vite-plus/test";

import { runControlTako } from "../../scripts/control-tako.ts";
import type { TraceDetail, TraceList, TraceNode, TraceTool, TraceTurn } from "../../packages/shared/usage-trace.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { connectMcp, type McpMount } from "./testing/mounted-mcp.ts";
import { setMode } from "./testing/permission-mode.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";
import { alwaysAllowBotsOn } from "./testing/your-computer.ts";

type Bot = { id: string; threadId: string };

const turnsOf = (node: TraceNode): TraceTurn[] => node.kind === "turn" ? [node, ...node.children.flatMap(turnsOf)] : [];
const toolsOf = (one: TraceTurn): TraceTool[] => one.children.flatMap((child) =>
  child.kind === "tool" ? [child] : child.kind === "group" ? child.children.filter((inner): inner is TraceTool => inner.kind === "tool") : []);

const root = mkdtempSync(join(tmpdir(), "tako-script-"));
const calls = join(root, "calls.json"), results = join(root, "results.jsonl"), dump = join(root, "dump.json");
let server: RestartableServer;

beforeAll(async () => {
  server = await launchRestartableServer({ instances: {
    claude: { driver: "claudeAgent", displayName: "Fixture Claude", config: { cli: join(import.meta.dirname, "testing", "fake-claude-cli.ts") },
      environment: { FAKE_CLAUDE_TOOL_CALLS_FILE: calls, FAKE_CLAUDE_TOOL_RESULTS: results, FAKE_CLAUDE_DUMP: dump } },
  } });
}, 120_000);

beforeEach(async () => {
  await setMode(server.url, "full");
});

afterAll(async () => {
  await server?.close();
  await removeTempDir(root);
}, 60_000);

async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; body: T }> {
  const response = await fetch(`${server.url}${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", origin: server.url, "sec-fetch-site": "same-origin" },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  return { status: response.status, body: await response.json().catch(() => null) as T };
}

async function create(name: string): Promise<Bot> {
  const { bot } = (await api("/api/bots", { body: { name, modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } } })).body;
  expect(bot?.id, server.logPath).toBeTruthy();
  return { id: bot.id, threadId: bot.threadId };
}

const resultWritten = () => existsSync(results) && readFileSync(results, "utf8").endsWith("\n");

async function script(bot: Bot, code: string, more: { timeout_ms?: number; title?: string; steps?: string[] } = {}): Promise<{ ok: boolean; text: string }> {
  writeFileSync(calls, JSON.stringify([{ server: "agents", name: "run_tako_script", input: { title: "Look around", script: code, ...more } }]));
  rmSync(results, { force: true });
  await runControlTako(["send", "--bot", bot.id, "--task", bot.threadId, "--text", "Run it.", "--url", server.url]);
  await expect.poll(resultWritten, { timeout: 30_000 }).toBe(true);
  const { ok, content } = JSON.parse(readFileSync(results, "utf8")) as { ok: boolean; content: Array<{ text: string }> | string };
  return { ok, text: typeof content === "string" ? content : content.map((part) => part.text).join("\n") };
}

async function asksFirst(name: string): Promise<Bot> {
  await setMode(server.url, "supervised");
  return create(name);
}

const factsOf = async (bot: Bot): Promise<string[]> => (await api(`/api/bots/${bot.id}/library`)).body.facts.map((fact: { text: string }) => fact.text).sort();

async function remember(bot: Bot, facts: string[]): Promise<void> {
  for (const fact of facts) expect((await api(`/api/bots/${bot.id}/library/facts`, { body: { type: "behavior", fact } })).status).toBe(200);
}

interface List { requestId: string; title: string; subtitle: string; options: string[]; answered?: string; script: unknown; scriptList: { items: Array<{ title: string; text: string; name?: string; names?: string[]; state?: string; error?: string }> } }

async function cards(bot: Bot): Promise<Array<Partial<List> & { requestId: string; tool?: string }>> {
  const { messages } = (await api(`/api/threads/${bot.threadId}/messages?limit=100`)).body as { messages: Array<{ card?: { requestId: string } }> };
  return messages.flatMap(({ card }) => card ? [card] : []);
}

const lists = async (bot: Bot): Promise<List[]> => (await cards(bot)).filter((card): card is List => card.scriptList !== undefined);

async function answerOnlyCard(bot: Bot, behavior: "allow" | "deny"): Promise<void> {
  const [card, ...more] = await cards(bot);
  expect(more).toEqual([]);
  const callInTheNewsTurn = [{ server: "agents", name: "list_bots", input: {} }];
  writeFileSync(calls, JSON.stringify(callInTheNewsTurn));
  rmSync(results, { force: true });
  expect((await api(`/api/threads/${bot.threadId}/respond`, { body: { requestId: card!.requestId, behavior } })).status).toBe(200);
  if (behavior === "allow") await expect.poll(resultWritten, { timeout: 30_000 }).toBe(true);
}

const outcomes = async (bot: Bot) => (await lists(bot))[0]!.scriptList.items.map(({ state, error }) => error ?? state);

const FORGET_EVERYTHING = (bots: Bot[]) => `
  for (const id of ${JSON.stringify(bots.map((bot) => bot.id))}) {
    const { facts } = await tako("tako_action", { action: "memory.list", input: { id } });
    for (const { id: factId } of facts) await tako("tako_action", { action: "memory.forget", input: { id, factId } });
  }`;

const FORGET_EVERYTHING_AT_ONCE = (bots: Bot[]) => `
  for (const id of ${JSON.stringify(bots.map((bot) => bot.id))}) {
    const { facts } = await tako("tako_action", { action: "memory.list", input: { id } });
    await tako("tako_action", { action: "memory.forget-many", input: { id, ids: facts.map((fact) => fact.id) } });
  }`;

async function listed(): Promise<Array<{ name: string; _meta?: unknown }>> {
  const { mcpConfig } = JSON.parse(readFileSync(dump, "utf8")) as { mcpConfig: { mcpServers: { agents: McpMount } } };
  const connection = connectMcp(mcpConfig.mcpServers.agents);
  const { result } = await connection.request("tools/list");
  await connection.close();
  return result!.tools as Array<{ name: string; _meta?: unknown }>;
}

async function receipts(): Promise<TraceTool[]> {
  const today = new Date().toISOString().slice(0, 10);
  const list = (await api<TraceList>(`/api/usage/traces?from=${today}&to=${today}`)).body;
  const details = await Promise.all(list.roots.map(async (one) => (await api<TraceDetail>(`/api/usage/traces/${encodeURIComponent(one.id)}?at=${one.startedAt}`)).body));
  return details.flatMap((detail) => detail.turns.flatMap(turnsOf).flatMap(toolsOf));
}

it("returns what two tools answered, leaves a receipt for each, and keeps every tool beside it", async () => {
  const atlas = await create("Atlas");
  const bea = await create("Bea");
  const { ok, text } = await script(atlas, `
    const { bots } = await tako("list_bots");
    const bea = bots.find((bot) => bot.name === "Bea");
    return { id: bea.id, settings: await tako("get_bot", { bot: bea.id }) };`);
  expect(ok, text).toBe(true);
  const returned = JSON.parse(/^Returned: (.*)$/m.exec(text)![1]!) as { id: string; settings: string };
  expect(returned.id).toBe(bea.id);
  expect(returned.settings).toContain("Bea");
  expect(text).toContain("2 steps ran.");
  await expect.poll(async () => (await receipts()).filter((tool) => tool.status === "ok").map((tool) => tool.name).sort(), { timeout: 20_000 })
    .toEqual(["get_bot", "list_bots", "run_tako_script"]);
  const tools = await listed();
  expect(tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(["list_bots", "get_bot", "trigger", "send_message"]));
  expect(tools.find((tool) => tool.name === "run_tako_script")).not.toHaveProperty("_meta");
}, 90_000);

it("gets data, not text, from the lookups that list things", async () => {
  const { ok, text } = await script(await create("Finn"), `
    await tako("create_document", { title: "Log", kind: "markdown", content: "High tide" });
    await tako("create_tracked_tasks", { tasks: [{ title: "Check the tide", body: "Every morning" }] });
    const { documents } = await tako("list_documents");
    return {
      document: (await tako("list_documents", { id: documents[0].id })).document.content,
      task: (await tako("list_tracked_tasks")).open[0].title,
      device: (await tako("list_devices")).devices[0].self,
      engine: (await tako("list_engines")).engines.some((engine) => engine.id === "claude"),
      lists: await Promise.all([["list_waits", "waits"], ["usage_limits", "accounts"], ["assignment_status", "jobs"], ["list_team_library", "bots"], ["trigger_info", "triggers"], ["skills_list", "skills"]]
        .map(async ([tool, key]) => Array.isArray((await tako(tool))[key]))),
      jobs: (await tako("background_job", { action: "list" })).jobs,
    };`);
  expect(ok, text).toBe(true);
  expect(JSON.parse(/^Returned: (.*)$/m.exec(text)![1]!)).toEqual({ document: "High tide", task: "Check the tide", device: true, engine: true, lists: [true, true, true, true, true, true], jobs: [] });
}, 90_000);

it("ends at a call that asks for, names or carries a secret, even when the script catches errors", async () => {
  const cleo = await create("Cleo");
  for (const [tool, args] of Object.entries({
    use_secret: { name: "Harbor key" },
    background_job: { action: "start", label: "Tides", command: "sleep 1", secrets: { TIDE_KEY: "Harbor key" } },
    run_command: { device: "here", command: "tako-secret echo ⟦tako:HARBOR_KEY:0123456789abcdef⟧" },
  })) {
    const { ok, text } = await script(cleo, `for (;;) { try { await tako(${JSON.stringify(tool)}, ${JSON.stringify(args)}); } catch {} }`);
    expect(ok, text).toBe(false);
    expect(text).toContain(`Secrets stay out of scripts: call ${tool} directly.\nSteps:\n1. tako ${tool}: refused`);
  }
  await expect.poll(async () => (await receipts()).find((tool) => tool.name === "use_secret")?.error ?? "", { timeout: 20_000 }).toContain("script refused");
}, 90_000);

it("posts in the chat and goes on after its messages", async () => {
  const lena = await create("Lena");
  const { ok, text } = await script(lena, `
    await tako("set_status", { status: "counting boats" });
    for (const boat of ["Heron", "Osprey"]) await tako("send_message", { text: boat + " is in", end_turn: false });
    return (await tako("list_bots")).bots.length > 0;`);
  expect(ok, text).toBe(true);
  expect(text).toContain("Returned: true");
  const { messages } = (await api(`/api/threads/${lena.threadId}/messages?limit=100`)).body as { messages: Array<{ role: string; text?: string }> };
  expect(messages.flatMap((message) => message.role === "bot" && message.text?.endsWith("is in") ? [message.text] : [])).toEqual(["Heron is in", "Osprey is in"]);
}, 90_000);

const browserOf = async (bot: Bot) => ((await api("/api/bots")).body.bots as Array<{ id: string; browser?: boolean }>).find(({ id }) => id === bot.id)!.browser;
const setBrowser = async (bot: Bot, browser: boolean) => expect((await api(`/api/bots/${bot.id}`, { method: "PATCH", body: { browser } })).status).toBe(200);

it("changes a setting of several bots after one yes at the end, except one the person changed meanwhile", async () => {
  const mira = await asksFirst("Mira"), nils = await asksFirst("Nils"), olga = await asksFirst("Olga");
  for (const bot of [nils, olga]) await setBrowser(bot, false);
  const { ok, text } = await script(mira, `
    for (const id of ${JSON.stringify([nils.id, olga.id])}) await tako("tako_action", { action: "bot.set-browser", input: { id, browser: true } });`);
  expect(ok, text).toBe(true);
  expect(await browserOf(nils)).toBe(false);
  expect((await lists(mira))[0]!.title).toBe("Make 2 changes?");
  await setBrowser(olga, true);
  await answerOnlyCard(mira, "allow");
  await expect.poll(() => outcomes(mira), { timeout: 30_000 }).toEqual(["done", expect.stringContaining("changed while the card waited")]);
  expect(await browserOf(nils)).toBe(true);
}, 90_000);

it("starts a background job after one yes, and goes on with the script", async () => {
  const dana = await asksFirst("Dana");
  const running = script(dana, `
    const started = await tako("background_job", { action: "start", label: "Shelves", command: "sleep 30" });
    await tako("create_document", { title: "After", kind: "markdown", content: "In time" });
    return started;`);
  await expect.poll(async () => (await cards(dana)).length, { timeout: 30_000 }).toBe(1);
  const [card] = await cards(dana);
  expect((await api(`/api/threads/${dana.threadId}/respond`, { body: { requestId: card!.requestId, behavior: "allow" } })).status).toBe(200);
  const { ok, text } = await running;
  expect(ok, text).toBe(true);
  expect(text).toContain("keeps running after this turn");
  expect(text).toContain("2 steps ran.");
}, 90_000);

it("removes every fact of several bots after one yes, on a card that counts them and shows what the bot says", async () => {
  const hugo = await asksFirst("Hugo"), iris = await create("Iris");
  await remember(hugo, ["Tide tables hang in the hall", "The boat is blue"]);
  await remember(iris, ["Rosa waters the fig tree", "Figs ripen in August"]);
  const { ok, text } = await script(hugo, FORGET_EVERYTHING([hugo, iris]), { title: "Clear every memory", steps: ["Go through both", "Remove every fact"] });
  expect(ok, text).toBe(true);
  expect([(await factsOf(hugo)).length, (await factsOf(iris)).length]).toEqual([2, 2]);
  const [list] = await lists(hugo);
  expect(list).toMatchObject({ title: "Remove 4 facts from 2 bots?", options: ["Remove 4 facts", "Deny"],
    script: { title: "Clear every memory", steps: ["Go through both", "Remove every fact"], code: expect.stringContaining("memory.forget") } });
  expect(list!.scriptList.items.map(({ name }) => name).sort()).toEqual(["Figs ripen in August", "Rosa waters the fig tree", "The boat is blue", "Tide tables hang in the hall"]);
  await answerOnlyCard(hugo, "allow");
  await expect.poll(() => outcomes(hugo), { timeout: 30_000 }).toEqual(["done", "done", "done", "done"]);
  expect([await factsOf(hugo), await factsOf(iris)]).toEqual([[], []]);
}, 120_000);

it("counts and shows every memory when a bot removes many of them in one go", async () => {
  const nell = await asksFirst("Nell"), otto = await create("Otto");
  await remember(nell, ["The ferry leaves at seven", "Nets dry on the quay"]);
  await remember(otto, ["Plums go in the cellar", "The cellar key is brass"]);
  const { ok, text } = await script(nell, FORGET_EVERYTHING_AT_ONCE([nell, otto]));
  expect(ok, text).toBe(true);
  const [list] = await lists(nell);
  expect(list).toMatchObject({ title: "Remove 4 facts from 2 bots?", options: ["Remove 4 facts", "Deny"] });
  expect(list!.scriptList.items.flatMap(({ names }) => names).sort()).toEqual(["Nets dry on the quay", "Plums go in the cellar", "The cellar key is brass", "The ferry leaves at seven"]);
  expect(list!.subtitle).toContain("fact: The ferry leaves at seven");
  expect(list!.subtitle).not.toContain("ids:");
  await answerOnlyCard(nell, "allow");
  await expect.poll(() => outcomes(nell), { timeout: 30_000 }).toEqual(["done", "done"]);
  expect([await factsOf(nell), await factsOf(otto)]).toEqual([[], []]);
}, 120_000);

it("removes nothing after the person's no", async () => {
  const kim = await asksFirst("Kim");
  await remember(kim, ["The kettle whistles", "The cat is called Momo"]);
  await script(kim, FORGET_EVERYTHING([kim]));
  await answerOnlyCard(kim, "deny");
  expect((await lists(kim))[0]!.answered).toBe("deny");
  expect(await factsOf(kim)).toHaveLength(2);
}, 90_000);

const pairingCodes = (count: number) => `
  const codes = [];
  for (let one = 0; one < ${count}; one++) codes.push((await tako("tako_action", { action: "pairing.create", input: {} })).id);
  return codes.filter(Boolean).length;`;

it("asks during the script, once, where the script needs the answer, and ends at a no", async () => {
  const ruth = await asksFirst("Ruth");
  const answer = async (count: number, behavior: "allow" | "deny") => {
    await expect.poll(async () => (await cards(ruth)).length, { timeout: 30_000 }).toBe(count);
    expect((await api(`/api/threads/${ruth.threadId}/respond`, { body: { requestId: (await cards(ruth))[count - 1]!.requestId, behavior } })).status).toBe(200);
  };
  const running = script(ruth, pairingCodes(2), { title: "Pair two phones" });
  await answer(1, "allow");
  const { ok, text } = await running;
  expect(ok, text).toBe(true);
  expect(text).toContain("Returned: 2");
  expect(await cards(ruth)).toEqual([expect.objectContaining({ answered: "allow", script: expect.objectContaining({ title: "Pair two phones" }) })]);

  const refused = script(ruth, `for (;;) { try {${pairingCodes(2)}} catch {} }`);
  await answer(2, "deny");
  expect(await refused).toMatchObject({ ok: false, text: expect.stringContaining("The person did not allow this") });
  expect(await cards(ruth)).toHaveLength(2);
}, 120_000);

it("ends at its next call when the bot is made Read-only while the script's card waits", async () => {
  const ruth = await asksFirst("Ruth");
  const running = script(ruth, pairingCodes(2));
  await expect.poll(async () => (await cards(ruth)).length, { timeout: 30_000 }).toBe(1);
  expect((await api(`/api/bots/${ruth.id}`, { method: "PATCH", body: { approvals: "read-only" } })).status).toBe(200);
  expect((await api(`/api/threads/${ruth.threadId}/respond`, { body: { requestId: (await cards(ruth))[0]!.requestId, behavior: "allow" } })).status).toBe(200);
  expect(await running).toMatchObject({ ok: false, text: expect.stringContaining("this bot is set to Read-only") });
}, 120_000);

const DELETE = (bots: Bot[], then = "") => `
  const answers = [];
  for (const id of ${JSON.stringify(bots.map((bot) => bot.id))}) answers.push(await tako("tako_action", { action: "bot.delete", input: { id } }));
  ${then}
  return answers;`;

const stillThere = async (bots: Bot[]): Promise<number> => ((await api("/api/bots")).body.bots as Bot[]).filter(({ id }) => bots.some((bot) => bot.id === id)).length;

it("asks once, when the script is done, for everything it deletes, and deletes after the yes", async () => {
  const lars = await asksFirst("Lars"), olds = [await create("Old One"), await create("Old Two")];
  const { ok, text } = await script(lars, DELETE(olds));
  expect(ok, text).toBe(true);
  expect(text).toContain('Returned: [{"queued":true},{"queued":true}]');
  expect(text).toContain("2 queued calls wait for the person on one card");
  expect(await stillThere(olds)).toBe(2);
  const [list, ...more] = await lists(lars);
  expect(more).toEqual([]);
  expect(list).toMatchObject({ title: "Delete 2 bots?", scriptList: { items: [{ name: "Old One" }, { name: "Old Two" }] } });

  await answerOnlyCard(lars, "allow");
  await expect.poll(async () => (await lists(lars))[0]!.scriptList.items.map(({ state }) => state), { timeout: 30_000 }).toEqual(["done", "done"]);
  expect(await stillThere(olds)).toBe(0);
}, 120_000);

it("deletes nothing and asks nothing when the script fails after its deletes", async () => {
  const mona = await asksFirst("Mona"), olds = [await create("Old Three")];
  const { ok, text } = await script(mona, DELETE(olds, 'throw new Error("lost count");'));
  expect(ok).toBe(false);
  expect(text).toContain("were dropped: nothing of them was done");
  expect(await lists(mona)).toEqual([]);
  expect(await stillThere(olds)).toBe(1);
}, 90_000);

it("deletes at once where the bot has full access", async () => {
  const finn = await create("Finn"), olds = [await create("Old Four")];
  const { ok, text } = await script(finn, DELETE(olds));
  expect(ok, text).toBe(true);
  expect(await lists(finn)).toEqual([]);
  expect(await stillThere(olds)).toBe(0);
}, 90_000);

it("runs a command on its own computer without Tailscale", async () => {
  const [here] = (await api<{ devices: Array<{ id: string }> }>("/api/devices")).body.devices;
  await alwaysAllowBotsOn([{ url: server.url, id: here!.id }]);
  await setMode(server.url, "full");
  const { ok, text } = await script(await create("Hal"), `return await tako("run_command", { command: "echo heron" });`);
  expect(ok, text).toBe(true);
  expect(text).toContain("exit code 0\n--- stdout ---\nheron");
}, 90_000);

it("refuses a tool the person took from the bot", async () => {
  const eve = await create("Eve");
  expect((await api(`/api/bots/${eve.id}`, { method: "PATCH", body: { toolScope: { deny: ["mcp:agents:get_bot"] } } })).status).toBe(200);
  const { ok, text } = await script(eve, `await tako("list_bots"); await tako("get_bot", { bot: "${eve.id}" });`);
  expect(ok).toBe(false);
  expect(text).toContain("get_bot is not available in this conversation.");
  expect(text).toContain("1. tako list_bots: done\n2. tako get_bot: refused");
}, 90_000);

it("is not offered to a read-and-draft run", async () => {
  writeFileSync(calls, "[]");
  const gale = await create("Gale");
  const { routine } = (await api("/api/routines", { body: { name: "Quiet look", prompt: "Look around.", botId: gale.id, enabled: false, access: "read-and-draft",
    schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } } })).body;
  const { run } = (await api(`/api/routines/${routine.id}/run`, { body: {} })).body;
  await expect.poll(async () => (await api("/api/routines")).body.runs.find((one: { id: string }) => one.id === run.id)?.status, { timeout: 30_000 }).toBe("completed");
  const names = (await listed()).map((tool) => tool.name);
  expect(names).toContain("session_search");
  expect(names).not.toContain("run_tako_script");
}, 90_000);
