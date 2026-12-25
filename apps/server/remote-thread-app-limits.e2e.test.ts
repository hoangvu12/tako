import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { runControlTako } from "../../scripts/control-tako.ts";
import { startFakeApps, type FakeApps } from "./testing/fake-apps.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "testing", "fake-claude-cli.ts");
const MODEL = { instanceId: "claude", model: "claude-opus-5" };

let linked: LinkedServers, apps: FakeApps, scratch: string, bot: { id: string; threadId: string };
let home: LinkedServer, far: LinkedServer, third: LinkedServer;

const json = (body: unknown) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const inApp = (turn: string, app: string, action: string, input: Record<string, unknown>) => ({ for: turn, server: "apps", name: "run_app_action", input: { app, action, input } });
const tries = (turn: string) => [
  inApp(turn, "slack", "slack_post_message", { channel: "general", text: `post: ${turn}` }),
  inApp(turn, "gmail", "gmail_search_email", { from: `mail: ${turn}` }),
  inApp(turn, "slack", "slack_list_channels", {}),
];
const searches = (turn: string) => ({ for: turn, server: "agents", name: "session_search", input: { query: `search: ${turn}` } });
const opens = (turn: string, title: string, message: string, extra: Record<string, unknown>) => ({ for: turn, server: "agents", name: "start_thread", input: { title, message, ...extra } });

async function resultOf(fragment: string): Promise<string> {
  const results = join(scratch, "results.jsonl");
  const find = () => existsSync(results) ? readFileSync(results, "utf8").split("\n").find((line) => line.includes(fragment)) : undefined;
  await expect.poll(find, { timeout: 60_000 }).toBeDefined();
  return find()!;
}

const reads = () => apps.calls.filter((call) => call.action === "slack_list_channels").length;

async function onlyReadsSlack(turn: string, readsSoFar: number): Promise<void> {
  expect(await resultOf(`post: ${turn}`)).toContain("may only read in Slack");
  expect(await resultOf(`mail: ${turn}`)).toContain("has no access to Gmail");
  await expect.poll(reads, { timeout: 30_000 }).toBeGreaterThanOrEqual(readsSoFar);
}

async function sayThere(threadId: string, text: string): Promise<void> {
  await expect.poll(async () => (await fetch(`${far.url}/api/bots/${bot.id}/messages`, { method: "POST", ...json({ threadId, text }) })).status, { timeout: 60_000 }).toBe(202);
}

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "tako-app-limits-"));
  writeFileSync(join(scratch, "calls.json"), JSON.stringify([
    opens("Start the far work.", "Far", "Do the far work.", { device: "server-a", plain: true, model_selection: MODEL }),
    ...tries("Do the far work."),
    opens("Do the far work.", "Below", "Do the work below.", {}),
    opens("Do the far work.", "Third", "Do the third work.", { device: "server-b", plain: true, model_selection: MODEL }),
    ...tries("Do the work below."), ...tries("Do the third work."), ...tries("Go on after the restart."), ...tries("Go on without limits."), { for: "Go on without limits.", server: "agents", name: "set_status", input: { text: "Tried them all" } },
    opens("Start the search work.", "Search far", "Search from far.", { device: "server-a", plain: true, model_selection: MODEL }),
    searches("Search from far."), opens("Search from far.", "Search below", "Search from below.", {}),
    searches("Search from below."), opens("Search from below.", "Search third", "Search from the third.", { device: "server-b", plain: true, model_selection: MODEL }),
    searches("Search from the third."),
  ]));
  apps = await startFakeApps();
  linked = await launchLinkedServers(["desktop-d", "server-a", "server-b"], { env: { TAKO_APP_CATALOG_DIR: apps.catalogDir }, instances: {
    claude: { driver: "claudeAgent", displayName: "Fixture", config: { cli: FAKE_CLI }, environment: { FAKE_CLAUDE_TOOL_CALLS_FILE: join(scratch, "calls.json"), FAKE_CLAUDE_TOOL_RESULTS: join(scratch, "results.jsonl") } },
  } });
  [home, far, third] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
  for (const { url } of [far, third]) for (const app of ["slack", "gmail"]) expect((await fetch(`${url}/api/connectors/apps/${app}/key`, { method: "POST", ...json({ values: apps.key }) })).status).toBe(201);
  const created = await fetch(`${home.url}/api/bots`, { method: "POST", ...json({ name: "Limited", settings: { approvalMode: "full" } }) });
  bot = ((await created.json()) as { bot: typeof bot }).bot;
  expect((await fetch(`${home.url}/api/bots/${bot.id}`, { method: "PATCH", ...json({ connectorScopes: { apps: { slack: "read" } } }) })).status).toBe(200);
}, 240_000);

afterAll(async () => {
  await linked?.close();
  await apps?.close();
  if (scratch) rmSync(scratch, { recursive: true, force: true });
}, 60_000);

it("a bot's plain threads on other devices keep its app limits, also below them, on a third device and after a restart, and use no apps where the limits aren't known", async () => {
  await runControlTako(["send", "--bot", bot.id, "--text", "Start the far work.", "--url", home.url]);
  const threadId = /thread id: ([\w-]+)/.exec(await resultOf('"title":"Far"'))![1]!;
  for (const [index, turn] of ["Do the far work.", "Do the work below.", "Do the third work."].entries()) await onlyReadsSlack(turn, index + 1);

  await far.stop();
  await far.start();
  await sayThere(threadId, "Go on after the restart.");
  await onlyReadsSlack("Go on after the restart.", 4);

  await far.stop();
  const kept = join(far.dataDir, "remote-threads.json");
  const saved = JSON.parse(readFileSync(kept, "utf8")) as { hosted: Array<{ apps?: unknown }> };
  for (const hosted of saved.hosted) delete hosted.apps;
  writeFileSync(kept, JSON.stringify(saved));
  await far.start();
  await sayThere(threadId, "Go on without limits.");
  await resultOf("Tried them all");
  expect(readFileSync(join(scratch, "results.jsonl"), "utf8")).not.toContain("Go on without limits.");
  expect(apps.calls.map((call) => call.action)).toEqual(Array(4).fill("slack_list_channels"));
}, 240_000);

it("a tool the bot is denied stays denied in the threads opened from its thread on another device", async () => {
  const created = await fetch(`${home.url}/api/bots`, { method: "POST", ...json({ name: "Denied", settings: { approvalMode: "full", toolScope: { deny: ["mcp:agents:session_search"] } } }) });
  const { bot: denied } = (await created.json()) as { bot: typeof bot };
  await runControlTako(["send", "--bot", denied.id, "--text", "Start the search work.", "--url", home.url]);
  const ran: Record<string, boolean> = {};
  for (const turn of ["Search from far.", "Search from below.", "Search from the third."]) ran[turn] = (JSON.parse(await resultOf(`search: ${turn}`)) as { ok: boolean }).ok;
  expect(ran).toEqual({ "Search from far.": false, "Search from below.": false, "Search from the third.": false });
}, 240_000);
