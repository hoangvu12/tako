import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { runControlTako } from "../../scripts/control-tako.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

let linked: LinkedServers;
let server: LinkedServer;
let mainBot: { id: string; threadId: string };

type Card = { title: string; requestId: string; options?: string[]; answered?: string };
type Bot = { id: string; name: string; threadId: string; pinned?: boolean; defaultBot?: unknown };

async function api(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
const bots = async () => (await api("GET", "/api/bots?messages=0")).body.bots as Bot[];
const cards = async () => ((await api("GET", `/api/threads/${mainBot.threadId}/messages?limit=200`)).body.messages as Array<{ card?: Card }>)
  .flatMap((message) => message.card?.requestId && message.card.options?.length ? [message.card] : []);
const openCard = async () => (await cards()).find((card) => !card.answered);
const asThePerson = () => ({ "sec-fetch-site": "same-origin", origin: server.url });
const answer = async (card: Card, behavior: "allow" | "deny") =>
  expect((await api("POST", `/api/threads/${mainBot.threadId}/respond`, { requestId: card.requestId, behavior }, asThePerson())).status).toBeLessThan(300);
const mode = async (to: "auto" | "full" | "supervised") => expect((await api("PATCH", "/api/config", { permissions: { mode: to } })).status).toBe(200);
const asABotsShell = (method: string, path: string, body: unknown) => new Promise<number>((resolve, reject) => {
  const sent = request(`${server.url}${path}`, { method, headers: { "content-type": "application/json" } }, (answer) => { answer.resume(); resolve(answer.statusCode!); });
  sent.on("error", reject);
  sent.end(JSON.stringify(body));
});
const spare = async (name: string) => (await api("POST", "/api/bots", { name })).body.bot as Bot;

function mainBotTurn(key: string, steps: unknown[]): Promise<string[]> {
  writeFileSync(server.planPath, JSON.stringify({ [mainBot.id]: { script: [{ key, match: [key], steps, reply: `${key} done.`, timeoutMs: 90_000 }] } }));
  const evidence = `${server.planPath}.evidence.jsonl`;
  const turn = () => existsSync(evidence)
    ? readFileSync(evidence, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)).find((entry) => entry.planKey === key) : undefined;
  return (async () => {
    const sent = await api("POST", `/api/bots/${mainBot.id}/messages`, { text: `${key}: over to you.`, threadId: mainBot.threadId });
    expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
    await expect.poll(() => turn() !== undefined, { timeout: 90_000 }).toBe(true);
    await runControlTako(["wait", "--bot", mainBot.id, "--task", mainBot.threadId, "--timeout", "60", "--url", server.url]);
    return turn().evidence.filter((entry: any) => entry?.step).map((entry: any) => String(entry.response.result?.content?.[0]?.text ?? entry.response.error?.message ?? ""));
  })();
}

beforeAll(async () => {
  linked = await launchLinkedServers(["server-a"], { scripted: true });
  [server] = linked.servers as [LinkedServer];
  mainBot = (await bots()).find((bot) => bot.defaultBot)!;
}, 120_000);

afterAll(async () => { await linked?.close(); }, 60_000);

it("deletes a bot at Full access without showing a card", async () => {
  await mode("full");
  const gone = await spare("Spare one");
  await mainBotTurn("PM-FULL", [{ tool: "tako_action", arguments: { action: "bot.delete", input: { id: gone.id } } }]);
  expect(await cards()).toEqual([]);
  expect((await bots()).map((bot) => bot.id)).not.toContain(gone.id);
}, 180_000);

it("cleans up storage and confirms a purchase at Full access without showing a card", async () => {
  await mode("full");
  const before = (await cards()).length;
  const said = await mainBotTurn("PM-FULL-CLEAN", [
    { tool: "tako_action", arguments: { action: "storage.clean", input: {} }, anyOutcome: true },
    { tool: "tako_action", arguments: { action: "storage.clean-chat", input: { bot: mainBot.id, conversation: mainBot.threadId } }, anyOutcome: true },
    { tool: "tako_action", arguments: { action: "engine.leftover-files-remove", input: { id: "claude" } }, anyOutcome: true },
    { tool: "confirm_purchase", arguments: { summary: { merchant: "Acme Kitchen", items: [{ name: "Kettle", quantity: 1 }], total: "$40.00" } }, anyOutcome: true },
  ]);
  expect(said).toEqual([
    expect.stringContaining("Clean up caches and old temporary files, also on the bots' computers: done."),
    expect.stringContaining("The bot is working in that chat"),
    expect.stringContaining("Only Antigravity has leftover files to clear"),
    expect.stringContaining("This purchase is confirmed"),
  ]);
  expect(await cards()).toHaveLength(before);
}, 180_000);

it("asks before each change on Supervised, and a no changes nothing", async () => {
  await mode("supervised");
  const kept = await spare("Spare two");
  const first = mainBotTurn("PM-SUP-1", [{ tool: "tako_action", arguments: { action: "bot.set-composio", input: { id: kept.id, composio: false } } }]);
  await expect.poll(openCard, { timeout: 60_000 }).toBeDefined();
  await answer((await openCard())!, "allow");
  await first;
  expect((await bots()).find((bot) => bot.id === kept.id)).toMatchObject({ composio: false });

  const second = mainBotTurn("PM-SUP-2", [{ tool: "tako_action", arguments: { action: "bot.set-composio", input: { id: kept.id, composio: true } }, expectError: true }]);
  await expect.poll(openCard, { timeout: 60_000 }).toBeDefined();
  await answer((await openCard())!, "deny");
  await second;
  expect((await bots()).find((bot) => bot.id === kept.id)).toMatchObject({ composio: false });
  expect((await cards()).at(-1)).toMatchObject({ answered: "deny" });
}, 240_000);

it("refuses a Read-only bot's change in words, with no card, in every mode", async () => {
  const kept = await spare("Spare three");
  expect((await api("PATCH", `/api/bots/${mainBot.id}`, { approvals: "read-only" }, asThePerson())).status).toBe(200);
  const before = (await cards()).length;
  for (const to of ["full", "auto", "supervised"] as const) {
    await mode(to);
    const refused = await mainBotTurn(`PM-RO-${to}`, [
      { tool: "tako_action", arguments: { action: "bot.delete", input: { id: kept.id } }, expectError: true },
      { tool: "tako_action", arguments: { action: "bot.set-pinned", input: { id: kept.id, pinned: true } }, expectError: true },
      { tool: "tako_action", arguments: { action: "bot-job.stop", input: { id: kept.id, jobId: "any" } }, expectError: true },
      { tool: "app_settings", arguments: { action: "set", setting: "theme", value: "midnight" }, expectError: true },
      { tool: "create_tracked_tasks", arguments: { tasks: [{ title: "Order seeds", body: "Tomatoes" }] }, expectError: true },
      { tool: "create_document", arguments: { title: "Garden rules", kind: "markdown", content: "Water at noon." }, expectError: true },
    ]);
    expect(refused).toHaveLength(6);
    for (const words of refused) expect(words).toContain("this bot is set to Read-only");
  }
  expect(await cards()).toHaveLength(before);
  expect((await bots()).find((bot) => bot.id === kept.id)?.pinned ?? false).toBe(false);
  expect((await api("GET", "/api/config")).body.theme).not.toBe("midnight");
  expect((await api("GET", `/api/bots/${mainBot.id}/documents`)).body.documents ?? []).toEqual([]);
}, 300_000);

it("lets a Read-only bot hand over a file from the chat's own folder, and draws, waits for and attaches nothing else", async () => {
  await mode("full");
  const ownFolder = join(server.dataDir, "task-workspaces", mainBot.id, mainBot.threadId), elsewhere = join(server.dataDir, "workspaces", mainBot.id);
  for (const folder of [ownFolder, elsewhere]) { mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, "report.txt"), "The answer."); }
  const told = await mainBotTurn("PM-RO-FILES", [
    { tool: "attach_file", arguments: { path: join(ownFolder, "report.txt") } },
    { tool: "attach_file", arguments: { path: join(elsewhere, "report.txt") }, expectError: true },
    { tool: "draw_design", arguments: { name: "Shop app", code: 'Insert("canvas", { type: "frame", name: "Home", width: 390, height: 200 });' }, expectError: true },
    { tool: "wait_until", arguments: { label: "lunch", kind: "time", minutes: 600 }, expectError: true },
    { tool: "cancel_wait", arguments: { id: "any" }, expectError: true },
  ]);
  expect(told[0]).toContain("Attached report.txt");
  expect(told).toHaveLength(5);
  for (const words of told.slice(1)) expect(words).toContain("this bot is set to Read-only");
  const attached = ((await api("GET", `/api/threads/${mainBot.threadId}/messages?limit=200`)).body.messages as Array<{ attachments?: Array<{ name: string }> }>).flatMap((message) => message.attachments ?? []);
  expect(attached.map(({ name }) => name)).toEqual(["report.txt"]);
  expect((await api("GET", `/api/bots/${mainBot.id}/designs`)).body.designs ?? []).toEqual([]);
}, 240_000);

it("creates a bot Read-only when the request that creates it says so", async () => {
  const made = await api("POST", "/api/bots", { name: "Spare copy", settings: { approvals: "read-only" } });
  expect(made.status).toBe(201);
  expect((await bots()).find((bot) => bot.id === made.body.bot.id)).toMatchObject({ approvals: "read-only" });
});

it("lets only the person change the mode or the checking model; a caller with no page behind it saves other settings", async () => {
  await mode("supervised");
  expect(await asABotsShell("PATCH", "/api/config", { permissions: { mode: "full" } })).toBe(403);
  expect(await asABotsShell("PATCH", "/api/config", { permissions: { checkingModel: null } })).toBe(403);
  expect((await api("GET", "/api/config")).body.permissions).toMatchObject({ mode: "supervised" });
  expect(await asABotsShell("PATCH", "/api/config", { features: { skillAuthoring: true } })).toBe(200);
  await mode("full");
  expect((await api("GET", "/api/config")).body.permissions).toMatchObject({ mode: "full" });
}, 60_000);
