import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it } from "vite-plus/test";

import { runControlTako } from "../../scripts/control-tako.ts";
import { ASK_ABOUT_BLOCKED_STEP_TOOL } from "./drivers/agents-blocked-step-tool.ts";
import { blockIn } from "./testing/blocked-step.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { fakeAgentBrowser } from "./testing/fake-agent-browser.ts";
import { startFakeApps, type FakeApps } from "./testing/fake-apps.ts";
import { setMode } from "./testing/permission-mode.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";

type Bot = { id: string; threadId: string };
interface Card { requestId: string; title: string; subtitle: string; autoApplied?: boolean; notAskedBecause?: string;  tool?: string; answered?: string; revision?: number; email?: unknown; script?: { first?: string }; scriptList?: { items: Array<{ title: string; text: string; state?: string }> } }

const root = mkdtempSync(join(tmpdir(), "tako-script-apps-"));
const calls = join(root, "calls.json"), results = join(root, "results.jsonl"), secondAi = join(root, "second-ai.json"), checks = join(root, "checks.jsonl");
let apps: FakeApps, browser: Awaited<ReturnType<typeof fakeAgentBrowser>>, server: RestartableServer;

beforeAll(async () => {
  writeFileSync(secondAi, "{}");
  apps = await startFakeApps();
  browser = await fakeAgentBrowser("https://accounts.example.com/login");
  server = await launchRestartableServer({ env: { TAKO_APP_CATALOG_DIR: apps.catalogDir, ...browser.env }, instances: {
    claude: { driver: "claudeAgent", displayName: "Fixture Claude", config: { cli: join(import.meta.dirname, "testing", "fake-claude-cli.ts") },
      environment: { FAKE_CLAUDE_TOOL_CALLS_FILE: calls, FAKE_CLAUDE_TOOL_RESULTS: results, FAKE_CLAUDE_VERSION: "2.1.296", FAKE_CLAUDE_TEXT_ROUTES: secondAi, FAKE_CLAUDE_TEXT_LOG: checks } },
  } });
  for (const app of ["gmail", "googlecalendar", "slack"]) await api(`/api/connectors/apps/${app}/key`, { body: { values: apps.key } }, 201);
}, 120_000);

afterAll(async () => {
  await server?.close();
  await browser?.close();
  await apps?.close();
  await removeTempDir(root);
}, 60_000);

beforeEach(async () => {
  apps.calls.length = 0;
  await setMode(server.url, "supervised");
});

async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}, expected = 200): Promise<T> {
  const response = await fetch(`${server.url}${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", origin: server.url, "sec-fetch-site": "same-origin" },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  const body = await response.json().catch(() => null);
  expect(response.status, `${path}: ${JSON.stringify(body)}`).toBe(expected);
  return body as T;
}

async function create(name: string, settings: Record<string, unknown> = {}): Promise<Bot> {
  const { bot } = await api("/api/bots", { body: { name, modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } } }, 201);
  await api(`/api/bots/${bot.id}`, { method: "PATCH", body: { composio: true, browserProfile: "guest", ...settings } });
  return { id: bot.id, threadId: bot.threadId };
}

async function script(bot: Bot, code: string, first: object[] = []): Promise<{ ok: boolean; text: string }> {
  writeFileSync(calls, JSON.stringify([...first, { server: "agents", name: "run_tako_script", input: { title: "Look around", script: code } }]));
  rmSync(results, { force: true });
  await runControlTako(["send", "--bot", bot.id, "--task", bot.threadId, "--text", "Run it.", "--url", server.url]);
  await expect.poll(() => existsSync(results) && readFileSync(results, "utf8").split("\n").length > first.length + 1, { timeout: 40_000 }).toBe(true);
  writeFileSync(calls, "[]");
  const { ok, content } = JSON.parse(readFileSync(results, "utf8").trim().split("\n").at(-1)!) as { ok: boolean; content: Array<{ text: string }> | string };
  return { ok, text: typeof content === "string" ? content : content.map((part) => part.text).join("\n") };
}

const cards = async (bot: Bot): Promise<Card[]> =>
  (await api<{ messages: Array<{ card?: Card }> }>(`/api/threads/${bot.threadId}/messages?limit=100`)).messages.flatMap(({ card }) => card ? [card] : []);
const answer = (bot: Bot, { requestId, revision }: Card, behavior: "allow" | "deny") => api(`/api/threads/${bot.threadId}/respond`, { body: { requestId, behavior, ...(revision ? { revision } : {}) } });
const ran = () => apps.calls.map(({ app, action, input }) => [app, action, input]);

const letter = (to: string) => ({ receiver: [to], subject: "Friday", body: `Dear ${to.split("@")[0]}`, body_type: "plain_text" });
const runs = (app: string, action: string, input: unknown) => `await tako("run_app_action", ${JSON.stringify({ app, action, input })})`;

it("reads an app's own data, changes it after one yes, and sends and deletes only after the yes on the list", async () => {
  apps.answer = ({ action }) => action === "slack_list_channels" ? [{ id: "C1", name: "general" }] : { ok: true };
  const ada = await create("Ada");
  const running = script(ada, `
    const [channel] = ${runs("slack", "slack_list_channels", {})};
    for (const title of ["Mon", "Tue"]) await tako("run_app_action", { app: "googlecalendar", action: "google_calendar_create_event", input: { title } });
    return [channel.name, ${runs("gmail", "gmail_send_email", letter("bo@example.test"))}, ${runs("gmail", "gmail_send_email", letter("cy@example.test"))}, ${runs("slack", "slack_delete_message", { ts: "17" })}];`);
  await expect.poll(async () => (await cards(ada)).length, { timeout: 40_000 }).toBe(1);
  const [change] = await cards(ada);
  expect(change).toMatchObject({ script: { first: expect.stringContaining('"Mon"') } });
  await answer(ada, change!, "allow");
  const { ok, text } = await running;
  expect(ok, text).toBe(true);
  expect(text).toContain('Returned: ["general",{"queued":true},{"queued":true},{"queued":true}]');
  expect(ran()).toEqual([["slack", "slack_list_channels", {}], ["googlecalendar", "google_calendar_create_event", { title: "Mon" }], ["googlecalendar", "google_calendar_create_event", { title: "Tue" }]]);

  const [, list, ...more] = await cards(ada);
  expect(more).toEqual([]);
  expect(list!.title).toBe("Send 2 emails and make 1 change?");
  expect(list!.scriptList!.items).toMatchObject([
    { app: "Gmail", email: { to: "bo@example.test", subject: "Friday" }, text: expect.stringMatching(/To bo@example\.test\nSubject Friday\n\nDear bo/) },
    { app: "Gmail", email: { to: "cy@example.test", subject: "Friday" }, text: expect.stringMatching(/To cy@example\.test\nSubject Friday\n\nDear cy/) },
    { title: "Delete Message in Slack", text: expect.stringContaining('"ts": "17"') },
  ]);
  apps.calls.length = 0;
  await answer(ada, list!, "allow");
  await expect.poll(async () => (await cards(ada))[1]!.scriptList!.items.map(({ state }) => state), { timeout: 30_000 }).toEqual(["done", "done", "done"]);
  expect(ran()).toEqual([["gmail", "gmail_send_email", letter("bo@example.test")], ["gmail", "gmail_send_email", letter("cy@example.test")], ["slack", "slack_delete_message", { ts: "17" }]]);
}, 120_000);

it("puts a script's only email on the usual card, where the person can still change it", async () => {
  const eli = await create("Eli");
  const { ok, text } = await script(eli, `return ${runs("gmail", "gmail_send_email", letter("bo@example.test"))};`);
  expect(ok, text).toBe(true);
  const [card, ...more] = await cards(eli);
  expect(more).toEqual([]);
  expect(card).toMatchObject({ title: "Send this email?", email: { to: ["bo@example.test"], subject: "Friday" } });
  expect(ran()).toEqual([]);
}, 90_000);

it("sends messages at once where the bot has full access", async () => {
  await setMode(server.url, "full");
  const fay = await create("Fay");
  const { ok, text } = await script(fay, `for (const words of ["one", "two"]) await tako("run_app_action", { app: "slack", action: "slack_post_message", input: { channel: "C1", text: words } });`);
  expect(ok, text).toBe(true);
  expect(ran()).toEqual([["slack", "slack_post_message", { channel: "C1", text: "one" }], ["slack", "slack_post_message", { channel: "C1", text: "two" }]]);
  expect(await cards(fay)).toEqual([]);
}, 90_000);

it("on Auto, sends and deletes at once what the second AI allows, and lists at the end only the letters it wants seen", async () => {
  const verdict = (decision: "allow" | "block") => JSON.stringify({ decision, why: decision === "block" ? "Nobody asked for this." : "They asked for it.", rule: null });
  writeFileSync(secondAi, JSON.stringify({ "stranger@example.test": verdict("block"), "pinned-note": verdict("block"), neverAskRules: verdict("allow") }));
  writeFileSync(checks, "");
  await setMode(server.url, "auto");
  const dee = await create("Dee");
  const { ok, text } = await script(dee, `
    const sent = [];
    for (const to of ["bo", "stranger", "cy", "other-stranger"]) sent.push(await tako("run_app_action", { app: "gmail", action: "gmail_send_email", input: { receiver: [to + "@example.test"], subject: "Friday", body: "Hi", body_type: "plain_text" } }));
    sent.push(await tako("run_app_action", { app: "slack", action: "slack_delete_message", input: { ts: "17" } }));
    return sent.map((one) => one.queued === true);`);
  expect(ok, text).toBe(true);
  expect(text).toContain("Returned: [false,true,false,true,false]");
  expect(readFileSync(checks, "utf8").split("\n").filter((line) => line.includes("neverAskRules"))).toHaveLength(5);
  const target = ({ input }: { input: unknown }) => { const { receiver, ts } = input as { receiver?: string[]; ts?: string }; return receiver?.[0] ?? ts; };
  expect(apps.calls.map(target)).toEqual(["bo@example.test", "cy@example.test", "17"]);

  const shown = await cards(dee), list = shown.find((card) => card.scriptList);
  expect(shown.filter((card) => card !== list)).toMatchObject(Array(3).fill({ autoApplied: true, notAskedBecause: "second-ai" }));
  expect(list!.scriptList!.items).toMatchObject([{ email: { to: "stranger@example.test" } }, { email: { to: "other-stranger@example.test" } }]);
  apps.calls.length = 0;
  const callInTheNewsTurn = [{ server: "agents", name: "list_bots", input: {} }];
  writeFileSync(calls, JSON.stringify(callInTheNewsTurn));
  rmSync(results, { force: true });
  await answer(dee, list!, "allow");
  await expect.poll(() => existsSync(results) && readFileSync(results, "utf8").endsWith("\n"), { timeout: 40_000 }).toBe(true);
  writeFileSync(calls, "[]");
  expect(apps.calls.map(target)).toEqual(["stranger@example.test", "other-stranger@example.test"]);
}, 120_000);

it("on Auto, ends a script at a step the second AI blocks, and shows the card of that step alone once the bot asks about it", async () => {
  const blocked = JSON.stringify({ decision: "block", why: "Nobody asked for this.", rule: null });
  writeFileSync(secondAi, JSON.stringify({ neverAskRules: blocked }));
  await setMode(server.url, "auto");
  const hal = await create("Hal"), clean = `for (const ts of ["18", "19"]) await tako("run_app_action", { app: "slack", action: "slack_delete_message", input: { ts } });`;
  const { ok, text } = await script(hal, `try { ${clean} } catch { return "went on"; }`);
  expect(ok).toBe(false);
  expect(text).toContain("Nobody asked for this.");
  expect([ran(), await cards(hal)]).toEqual([[], []]);

  const again = script(hal, clean, [{ server: "agents", name: ASK_ABOUT_BLOCKED_STEP_TOOL, input: { block: blockIn(text) } }]);
  await expect.poll(async () => (await cards(hal)).length, { timeout: 40_000 }).toBe(1);
  const [card] = await cards(hal);
  expect(card).toMatchObject({ subtitle: expect.stringContaining('"ts": "18"'), stoppedBy: "second-ai" });
  await answer(hal, card!, "allow");
  expect(await again).toMatchObject({ ok: false, text: expect.stringContaining("Nobody asked for this.") });
  expect(ran()).toEqual([["slack", "slack_delete_message", { ts: "18" }]]);
  expect(await cards(hal)).toHaveLength(1);
}, 120_000);

it("changes nothing in an app the bot may only read", async () => {
  const gus = await create("Gus", { connectorScopes: { apps: { googlecalendar: "read" } } });
  const { ok, text } = await script(gus, `${runs("googlecalendar", "google_calendar_create_event", { title: "Mon" })};`);
  expect(ok).toBe(false);
  expect(text).toContain("only read in Google Calendar");
  expect(ran()).toEqual([]);
}, 90_000);

it.skipIf(process.platform === "win32")("works in the bot's browser", async () => {
  await api("/api/config", { method: "PATCH", body: { features: { browser: true } } });
  await setMode(server.url, "full");
  const ida = await create("Ida");
  const { ok, text } = await script(ida, `
    await tako("agent_browser_eval", { script: "document.querySelector('#email').value = 'ida'" });
    return await tako("agent_browser_get_url");`);
  expect(ok, text).toBe(true);
  expect(text).toContain("https://accounts.example.com/login");
  expect(browser.page.field("#email").value).toBe("ida");
}, 90_000);

it("does not ask again for what the person said no to on the list a script ended with", async () => {
  const gus = await create("Gus"), deletes = (ts: string) => ({ app: "slack", action: "slack_delete_message", input: { ts } });
  const code = `await tako("run_app_action", ${JSON.stringify(deletes("17"))});`;
  const running = script(gus, code, [
    { server: "agents", name: "run_tako_script", input: { title: "Tidy up", script: code } },
    { server: "apps", name: "run_app_action", input: deletes("18") },
  ]);
  await expect.poll(async () => (await cards(gus)).length, { timeout: 40_000 }).toBe(2);
  const [list, other] = await cards(gus);
  expect(list!.scriptList!.items).toHaveLength(1);
  await answer(gus, list!, "deny");
  await answer(gus, other!, "deny");
  expect((await running).text).toContain("already said no");
  expect(await cards(gus)).toHaveLength(2);
  expect(ran()).toEqual([]);
}, 120_000);
