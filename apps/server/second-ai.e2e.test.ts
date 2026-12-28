import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it } from "vite-plus/test";

import { launchVerificationServer, type VerificationServer } from "../../scripts/control-tako.ts";
import { ASK_ABOUT_BLOCKED_STEP_TOOL } from "./drivers/agents-blocked-step-tool.ts";
import { blockIn } from "./testing/blocked-step.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startFakeApps, type FakeApps } from "./testing/fake-apps.ts";
import { connectMcp, type McpConnection } from "./testing/mounted-mcp.ts";
import { setMode } from "./testing/permission-mode.ts";
import { signInAsPerson } from "./testing/your-computer.ts";

const folder = mkdtempSync(join(tmpdir(), "tako-second-ai-")), answers = join(folder, "answers.json"), checks = join(folder, "checks.jsonl");
const secondAi = (decision: "allow" | "block", why: string, rule: string | null = null, matchedRule: string | null = null) => writeFileSync(answers, JSON.stringify({ neverAskRules: JSON.stringify({ decision, why, rule, matchedRule }) }));
const questions = () => existsSync(checks) ? readFileSync(checks, "utf8").trim().split("\n").filter((line) => line.includes("neverAskRules")) : [];
const owner = randomBytes(32).toString("base64url"), realFetch = globalThis.fetch;
const sockets: Socket[] = [], mounts: McpConnection[] = [], working = new Set<string>();
let fixture: VerificationServer, apps: FakeApps;

beforeAll(async () => {
  secondAi("block", "Nobody asked for this.");
  globalThis.fetch = (input, init = {}) => realFetch(input, { ...init, headers: { ...Object.fromEntries(new Headers(init.headers)), "x-tako-desktop-owner": owner } });
  apps = await startFakeApps();
  fixture = await launchVerificationServer({ TAKO_APP_CATALOG_DIR: apps.catalogDir, FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_VERSION: "2.1.296", FAKE_CLAUDE_TEXT_ROUTES: answers, FAKE_CLAUDE_TEXT_LOG: checks, TAKO_TEST_DESKTOP_OWNER_TOKEN: owner });
  for (const app of ["gmail", "slack", "twitter"]) await api("POST", `/api/connectors/apps/${app}/key`, { values: apps.key }, 201);
}, 60_000);
afterEach(async () => {
  for (const botId of working) await api("POST", `/api/bots/${botId}/interrupt`);
  working.clear();
});
afterAll(async () => {
  globalThis.fetch = realFetch;
  for (const socket of sockets) socket.destroy();
  await Promise.all(mounts.map((mount) => mount.close()));
  await fixture?.close();
  await apps?.close();
  await removeTempDir(folder);
});

async function api(method: string, path: string, body?: unknown, status = 200) {
  const { url } = fixture.info;
  const response = await fetch(url + path, { method, headers: { origin: url, "content-type": "application/json", ...await signInAsPerson(url) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json() as any;
  expect(response.status, `${method} ${path}: ${JSON.stringify(result)}`).toBe(status);
  return result;
}

async function turnOf(mode: "auto" | "supervised" | "full", more?: Record<string, unknown>) {
  const { dataDir } = fixture.info, dumpPath = join(dataDir, "fake-claude-dump.json");
  const { bot } = await api("POST", "/api/bots", { name: `Scout ${randomUUID().slice(0, 4)}`, modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } }, 201);
  await setMode(fixture.info.url, mode);
  if (more) await api("PATCH", `/api/bots/${bot.id}`, more);
  rmSync(dumpPath, { force: true });
  await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Tidy up the old logs." }, 202);
  working.add(bot.id);
  await expect.poll(() => existsSync(dumpPath), { timeout: 15_000 }).toBe(true);
  const dump = JSON.parse(readFileSync(dumpPath, "utf8"));
  const cards = async (): Promise<any[]> => (await api("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages.flatMap((message: any) => message.card ?? []);
  const engineAsks = async (tool: string, input: Record<string, unknown>) => {
    const socket = connect(dump.askSocket);
    sockets.push(socket);
    const id = randomUUID();
    let said = "";
    const answer = new Promise<{ behavior: string }>((resolve, reject) => {
      socket.once("error", reject);
      socket.on("data", (chunk) => { said += chunk; if (said.includes("\n")) resolve(JSON.parse(said.split("\n")[0]!)); });
    });
    socket.write(`${JSON.stringify({ t: "ask", id, tool, input })}\n`);
    return { answer };
  };
  const calls = async (name: string, args: Record<string, unknown>, server: "agents" | "apps" = "agents") => {
    const mount = connectMcp(dump.mcpConfig.mcpServers[server]);
    mounts.push(mount);
    return (await mount.request("tools/call", { name, arguments: args })).result!;
  };
  const asksThePerson = async (refusal: string) => {
    expect((await cards()).filter((card) => !card.answered)).toEqual([]);
    expect(await calls(ASK_ABOUT_BLOCKED_STEP_TOOL, { block: blockIn(refusal) })).not.toMatchObject({ isError: true });
  };
  return {
    bot, cards, engineAsks, calls,
    engineAsksPerson: async (tool: string, input: Record<string, unknown>) => {
      const refused = await (await engineAsks(tool, input)).answer;
      expect(refused).toMatchObject({ behavior: "deny" });
      await asksThePerson(JSON.stringify(refused).replaceAll('\\"', '"'));
      return engineAsks(tool, input);
    },
    callsAsked: async (name: string, args: Record<string, unknown>, server?: "agents" | "apps") => {
      const refused = await calls(name, args, server);
      expect(refused).toMatchObject({ isError: true });
      await asksThePerson(refused.content![0]!.text!);
      return { answer: calls(name, args, server) };
    },
    waiting: async () => {
      await expect.poll(async () => (await cards()).some((card) => !card.answered), { timeout: 15_000 }).toBe(true);
      return (await cards()).find((card) => !card.answered);
    },
    respond: (requestId: string, behavior: "allow" | "deny", more: { saveRule?: true; edits?: Record<string, unknown>; revision?: number } = {}) => api("POST", `/api/threads/${bot.threadId}/respond`, { requestId, behavior, ...more }),
    now: async () => (await api("GET", "/api/bots")).bots.find((one: any) => one.id === bot.id),
  };
}

it("shows no card for a step nobody blocked, or for another step than the blocked one", async () => {
  const turn = await turnOf("auto");
  secondAi("block", "Nobody asked for this.");
  expect(await turn.calls(ASK_ABOUT_BLOCKED_STEP_TOOL, { block: "0badc0de" })).toMatchObject({ isError: true });
  const { answer } = await turn.engineAsks("Bash", { command: "rm -r music" });
  await turn.calls(ASK_ABOUT_BLOCKED_STEP_TOOL, { block: blockIn(JSON.stringify(await answer).replaceAll('\\"', '"')) });
  expect(await (await turn.engineAsks("Bash", { command: "rm -r music videos" })).answer).toMatchObject({ behavior: "deny" });
  expect(await turn.cards()).toEqual([]);
}, 60_000);

it("asks the person at once about a command their Ask first rule covers", async () => {
  const RULE = "Deleting files", turn = await turnOf("auto");
  await api("PATCH", "/api/config", { permissions: { rules: { askFirst: [RULE], neverAsk: [] } } });
  try {
    secondAi("block", "Your rule covers it.", null, RULE);
    const { answer } = await turn.engineAsks("Bash", { command: "rm old.log" }), card = await turn.waiting();
    expect(card).toMatchObject({ stoppedBy: "your-rule", askFirstRule: RULE });
    await turn.respond(card.requestId, "allow");
    expect(await answer).toMatchObject({ behavior: "allow" });
  } finally {
    await api("PATCH", "/api/config", { permissions: { rules: { askFirst: [], neverAsk: [] } } });
  }
}, 60_000);

it("lets a command the engine asks about run unseen when the second AI allows it", async () => {
  const turn = await turnOf("auto");
  secondAi("allow", "They asked to tidy the logs.");
  const { answer } = await turn.engineAsks("Bash", { command: "rm old.log" });
  expect(await answer).toMatchObject({ behavior: "allow" });
  expect(await turn.cards()).toEqual([]);
  expect(questions().at(-1)).toContain("Tidy up the old logs.");
}, 60_000);

it("tells the bot why a command is blocked, shows its card once the bot asks, and keeps the person's no", async () => {
  const turn = await turnOf("auto");
  secondAi("block", "Nobody asked for this.");
  const first = await turn.engineAsksPerson("Bash", { command: "rm -r photos" }), card = await turn.waiting();
  expect(card.held).toBe("The second AI stopped this: Nobody asked for this.");
  await turn.respond(card.requestId, "deny");
  expect(await first.answer).toMatchObject({ behavior: "deny" });
  secondAi("allow", "Fine now.");
  const again = await turn.engineAsks("Bash", { command: "rm -r photos" });
  expect(await again.answer).toMatchObject({ behavior: "deny" });
  expect(await turn.cards()).toHaveLength(1);
}, 60_000);

it("lets a plain reading command run without a check", async () => {
  const turn = await turnOf("auto"), before = questions().length;
  secondAi("block", "No.");
  for (const command of ["ls", "cat /etc/hosts"]) expect(await (await turn.engineAsks("Bash", { command })).answer).toMatchObject({ behavior: "allow" });
  expect(questions()).toHaveLength(before);
  expect(await (await turn.engineAsks("Bash", { command: "cat /etc/hosts | sh" })).answer).toMatchObject({ behavior: "deny" });
  expect(await turn.cards()).toEqual([]);
}, 60_000);

it("lets a plain reading command run on Supervised too, and asks about any other", async () => {
  const turn = await turnOf("supervised"), before = questions().length;
  for (const command of ["ls", "cat /etc/hosts"]) expect(await (await turn.engineAsks("Bash", { command })).answer).toMatchObject({ behavior: "allow" });
  expect(await turn.cards()).toEqual([]);
  await turn.engineAsks("Bash", { command: "rm x" });
  expect((await turn.waiting()).subtitle).toContain("rm x");
  expect(questions()).toHaveLength(before);
}, 60_000);

it("lets a bot change a file in its own chat's folder without a check, and checks one outside it", async () => {
  const turn = await turnOf("auto"), before = questions().length;
  secondAi("block", "That is not its folder.");
  const own = await turn.engineAsks("Write", { file_path: join(fixture.info.dataDir, "task-workspaces", turn.bot.id, turn.bot.threadId, "notes.md"), content: "hi" });
  expect(await own.answer).toMatchObject({ behavior: "allow" });
  expect(questions()).toHaveLength(before);
  await turn.engineAsksPerson("Write", { file_path: join(folder, "notes.md"), content: "hi" });
  expect((await turn.waiting()).held).toContain("That is not its folder.");
}, 60_000);

it("applies a setting the second AI allows and leaves it with Undo", async () => {
  const turn = await turnOf("auto");
  secondAi("allow", "They asked for it.");
  await turn.calls("tako_action", { action: "bot.set-composio", input: { id: turn.bot.id, composio: false } });
  const [card] = await turn.cards();
  expect(card).toMatchObject({ answered: "allow", settingsChange: expect.anything() });
  expect(card.held).toBeUndefined();
}, 60_000);

it("shows a setting's card without a receipt beside it when the person allows the change", async () => {
  const turn = await turnOf("auto");
  secondAi("block", "Nobody asked for this.");
  const { answer: call } = await turn.callsAsked("tako_action", { action: "bot.set-composio", input: { id: turn.bot.id, composio: false } }), card = await turn.waiting();
  expect(card.held).toContain("Nobody asked for this.");
  await turn.respond(card.requestId, "allow");
  expect((await call).isError).not.toBe(true);
  expect(await turn.now()).toMatchObject({ composio: false });
  expect(await turn.cards()).toMatchObject([{ requestId: card.requestId, answered: "allow", settingsChange: { applied: true } }]);
}, 60_000);

it("asks the person before an undo whose change can't be read here, whatever the second AI says", async () => {
  const turn = await turnOf("auto"), before = questions().length;
  secondAi("allow", "Fine.");
  const undo = turn.calls("tako_action", { action: "thread.undo", input: { id: turn.bot.threadId, requestId: randomUUID() } }), card = await turn.waiting();
  expect(questions()).toHaveLength(before);
  await turn.respond(card.requestId, "deny");
  expect(await undo).toMatchObject({ isError: true });
}, 60_000);

it("names what an Action deletes, and keeps the person's no when the bot tries it again in a script", async () => {
  const turn = await turnOf("auto"), { webhook } = await api("POST", "/api/webhooks", { name: "Old leads", prompt: "Draft a follow-up.", botId: turn.bot.id }, 201);
  const wanted = { action: "webhook.delete", input: { id: webhook.id } };
  secondAi("block", "Nobody asked for this.");
  const { answer: call } = await turn.callsAsked("tako_action", wanted), card = await turn.waiting();
  expect(card.subtitle).toContain("Old leads");
  expect(questions().at(-1)).toContain("Old leads");
  await turn.respond(card.requestId, "deny");
  await call;
  await turn.calls("run_tako_script", { title: "Clean up", script: `return await tako("tako_action", ${JSON.stringify(wanted)});` });
  expect(await turn.cards()).toHaveLength(1);
  expect((await api("GET", "/api/webhooks")).webhooks.map((one: any) => one.id)).toContain(webhook.id);
}, 60_000);

it("names the automation a bot wants to delete to the person and the second AI, and keeps it until one agrees", async () => {
  const turn = await turnOf("auto"), { webhook } = await api("POST", "/api/webhooks", { name: "Sales leads", prompt: "Draft a follow-up.", botId: turn.bot.id }, 201);
  secondAi("block", "Nobody asked for this.");
  const { answer: call } = await turn.callsAsked("delete_trigger", { trigger_id: webhook.id }), card = await turn.waiting();
  expect(card.subtitle).toBe("trigger: Sales leads");
  expect(questions().at(-1)).toContain("Sales leads");
  await turn.respond(card.requestId, "deny");
  expect(await call).toMatchObject({ isError: true });
  expect((await api("GET", "/api/webhooks")).webhooks.map((one: any) => one.name)).toContain("Sales leads");
}, 60_000);

it("refuses to delete the bot itself before it asks anyone", async () => {
  const { bots } = await api("GET", "/api/bots"), chief = bots.find((one: any) => one.chiefOfStaff);
  if (chief) await api("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: false });
  const turn = await turnOf("auto", { chiefOfStaff: true }), before = questions().length;
  expect(await turn.calls("propose_bot_deletion", { bot_id: turn.bot.id, reason: "Not used" })).toMatchObject({ isError: true });
  expect(questions()).toHaveLength(before);
  expect(await turn.cards()).toEqual([]);
}, 60_000);

it("deletes another bot after one card, and leaves no second row for it", async () => {
  const { bots } = await api("GET", "/api/bots"), chief = bots.find((one: any) => one.chiefOfStaff);
  if (chief) await api("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: false });
  const { bot: old } = await api("POST", "/api/bots", { name: "Dusty" }, 201), turn = await turnOf("auto", { chiefOfStaff: true });
  secondAi("block", "Nobody asked for this.");
  const { answer: call } = await turn.callsAsked("propose_bot_deletion", { bot_id: old.id, reason: "Not used" }), card = await turn.waiting();
  expect(card).toMatchObject({ held: expect.stringContaining("Nobody asked for this."), subtitle: "bot: Dusty\nwhy: Not used" });
  await turn.respond(card.requestId, "allow");
  const said = await call;
  expect(said.isError, said.content![0]!.text).not.toBe(true);
  expect((await api("GET", "/api/bots")).bots.map((one: any) => one.name)).not.toContain("Dusty");
  expect(await turn.cards()).toHaveLength(1);
}, 60_000);

it("adds no server before the second AI or the person agrees", async () => {
  const turn = await turnOf("auto");
  secondAi("block", "Nobody asked for this.");
  const { answer: call } = await turn.callsAsked("mcp_server", { action: "add", name: "docs", url: "https://docs.example.com/mcp" }), card = await turn.waiting();
  expect(card.held).toContain("Nobody asked for this.");
  await turn.respond(card.requestId, "deny");
  expect(await call).toMatchObject({ isError: true });
  expect((await turn.calls("mcp_server", { action: "list" })).content![0]!.text).not.toContain("docs.example.com");
}, 60_000);

it.each([
  { action: "update", url: "https://other.example.com/mcp" }, { action: "enable" }, { action: "restart" }, { action: "sign_out" }, { action: "remove" },
])("checks $action on a server before it happens", async (change) => {
  const turn = await turnOf("auto"), name = `docs-${change.action.replace("_", "-")}`;
  secondAi("block", "Nobody asked for this.");
  await api("POST", "/api/mcp/servers", { name, url: "https://docs.example.com/mcp" }, 201);
  const { answer: call } = await turn.callsAsked("mcp_server", { ...change, name }), card = await turn.waiting();
  expect(card.held).toContain("Nobody asked for this.");
  await turn.respond(card.requestId, "deny");
  expect(await call).toMatchObject({ isError: true });
}, 60_000);

it("refuses a bot with a taken name before it asks anyone", async () => {
  const turn = await turnOf("auto"), before = questions().length;
  const refused = await turn.calls("create_bot", { name: turn.bot.name, role: "Draws logos.", instructions: "Draw logos." });
  expect(refused).toMatchObject({ isError: true, content: [{ text: expect.stringContaining("already exists") }] });
  expect(questions()).toHaveLength(before);
  expect(await turn.cards()).toEqual([]);
}, 60_000);

it("makes no bot for a bot on Auto before the second AI or the person agrees", async () => {
  const turn = await turnOf("auto");
  secondAi("block", "Nobody asked for another bot.");
  const { answer: call } = await turn.callsAsked("create_bot", { name: "Pixel", role: "Draws logos.", instructions: "Draw logos." });
  const card = await turn.waiting();
  expect(card.held).toContain("Nobody asked for another bot.");
  await turn.respond(card.requestId, "deny");
  expect(await call).toMatchObject({ isError: true });
  expect((await api("GET", "/api/bots")).bots.map((one: any) => one.name)).not.toContain("Pixel");
}, 60_000);

it("asks on Supervised, without the second AI", async () => {
  const turn = await turnOf("supervised"), before = questions().length;
  secondAi("allow", "Fine.");
  await turn.engineAsks("Bash", { command: "rm old.log" });
  expect((await turn.waiting()).held ?? "").not.toContain("second AI");
  expect(questions()).toHaveLength(before);
}, 60_000);

it("logs a command's card that is shown without the second AI, after the person's no and a new message", async () => {
  const turn = await turnOf("auto"), rows = async () => (await api("GET", "/api/decisions")).decisions.filter((row: any) => row.botId === turn.bot.id);
  secondAi("block", "Nobody asked for this.");
  await turn.engineAsksPerson("Bash", { command: "rm -r photos" });
  await turn.respond((await turn.waiting()).requestId, "deny");
  await api("POST", `/api/bots/${turn.bot.id}/messages`, { threadId: turn.bot.threadId, text: "Go on." }, 202);
  const before = questions().length;
  await turn.engineAsks("Bash", { command: "rm -r photos" });
  const again = await turn.waiting();
  expect(questions()).toHaveLength(before);
  await expect.poll(async () => (await rows()).filter((row: any) => row.requestId === again.requestId), { timeout: 5_000 })
    .toMatchObject([{ decision: "card-shown", source: "no-grant", tool: "Bash" }]);
}, 60_000);

it("saves the rule the second AI offers on Always allow, shows it to the next check, and takes it back on Undo", async () => {
  const RULE = "Deleting old logs needs no question.";
  const turn = await turnOf("auto");
  secondAi("block", "Nobody asked to delete these.", RULE);
  const first = await turn.engineAsksPerson("Bash", { command: "rm -r logs/2025" }), card = await turn.waiting();
  expect(card).toMatchObject({ stoppedBy: "second-ai", ruleOffer: RULE });
  await turn.respond(card.requestId, "allow", { saveRule: true });
  expect(await first.answer).toMatchObject({ behavior: "allow" });
  expect((await turn.cards())[0].ruleSaved).toEqual({ rule: RULE });
  expect((await api("GET", "/api/config")).permissions.rules).toEqual({ askFirst: [], neverAsk: [RULE] });

  secondAi("allow", "Your rule covers it.");
  await (await turn.engineAsks("Bash", { command: "rm -r logs/2024" })).answer;
  expect(questions().at(-1)).toContain(RULE);

  expect((await api("POST", `/api/threads/${turn.bot.threadId}/card-rule`, { requestId: card.requestId, save: false })).rules.neverAsk).toEqual([]);
  expect((await turn.cards())[0].ruleSaved).toEqual({ rule: RULE, undone: true });
  await (await turn.engineAsks("Bash", { command: "rm -r logs/2023" })).answer;
  expect(questions().at(-1)).not.toContain(RULE);
}, 60_000);

const order = (merchant: string, total: string) => ({ summary: { merchant, items: [{ name: "Kettle", quantity: 1, price: total }], total } });

it("lets an order the second AI allows go with one line and no card, and asks when it never answers clearly", async () => {
  const turn = await turnOf("auto");
  secondAi("allow", "You asked for the kettle.");
  const said = await turn.calls("confirm_purchase", order("Acme", "$40.00"));
  expect(said.content![0]!.text).toContain("This purchase is confirmed");
  expect(await turn.cards()).toMatchObject([{ purchase: { merchant: "Acme", total: "$40.00" }, answered: "allow", autoApplied: true, notAskedBecause: "second-ai" }]);
  writeFileSync(answers, JSON.stringify({ neverAskRules: "Sounds fine to me!" }));
  const { answer: unclear } = await turn.callsAsked("confirm_purchase", order("Acme", "$41.00")), card = await turn.waiting();
  expect(card).toMatchObject({ purchase: { total: "$41.00" }, stoppedBy: "unchecked" });
  await turn.respond(card.requestId, "deny");
  expect(await unclear).toMatchObject({ isError: true });
}, 60_000);

it("saves an order's rule on Always allow, gives it to the second AI with the next order, and still asks for what it stops", async () => {
  const RULE = "Ordering from Acme up to $50", neverAsk = async () => (await api("GET", "/api/config")).permissions.rules.neverAsk;
  const turn = await turnOf("auto");
  secondAi("block", "You did not name a price.", RULE);
  const { answer: first } = await turn.callsAsked("confirm_purchase", order("Acme", "$40.00")), card = await turn.waiting();
  expect(card).toMatchObject({ purchase: { merchant: "Acme" }, stoppedBy: "second-ai", ruleOffer: RULE });
  await turn.respond(card.requestId, "allow", { saveRule: true });
  expect((await first).content![0]!.text).toContain("The person confirmed this purchase");
  expect(await neverAsk()).toEqual([RULE]);

  secondAi("allow", "Your rule covers it.", null, RULE);
  await turn.calls("confirm_purchase", order("Acme", "$45.00"));
  expect(questions().at(-1)).toContain(RULE);
  expect(questions().at(-1)).toContain("$45.00");
  expect((await turn.cards()).at(-1)).toMatchObject({ purchase: { total: "$45.00" }, answered: "allow", underRule: RULE });

  for (const [merchant, total] of [["Other Shop", "$40.00"], ["Acme", "$80.00"]] as const) {
    secondAi("block", "Your rule does not cover this.");
    const { answer: stopped } = await turn.callsAsked("confirm_purchase", order(merchant, total)), asking = await turn.waiting();
    expect(asking).toMatchObject({ purchase: { merchant, total }, held: expect.stringContaining("Your rule does not cover this.") });
    await turn.respond(asking.requestId, "deny");
    expect(await stopped).toMatchObject({ isError: true });
  }

  await api("POST", `/api/threads/${turn.bot.threadId}/card-rule`, { requestId: card.requestId, save: false });
  expect(await neverAsk()).toEqual([]);
  secondAi("allow", "You asked for it.");
  await turn.calls("confirm_purchase", order("Acme", "$46.00"));
  expect(questions().at(-1)).not.toContain(RULE);
}, 60_000);

it("saves the rule of a security setting's card on Always allow, and Undo of the rule leaves the setting changed and asks about the same changes again", async () => {
  const RULE = "Turning connected apps on or off for a bot", neverAsk = async () => (await api("GET", "/api/config")).permissions.rules.neverAsk;
  const turn = await turnOf("auto");
  await api("PATCH", `/api/bots/${turn.bot.id}`, { composio: true });
  secondAi("block", "This changes what the bot may use.", RULE);
  const change = (composio: boolean) => ["tako_action", { action: "bot.set-composio", input: { id: turn.bot.id, composio } }] as const;
  const { answer: changing } = await turn.callsAsked(...change(false)), card = await turn.waiting();
  expect(card).toMatchObject({ settingsChange: { rows: [{ setting: "bot.composio" }] }, stoppedBy: "second-ai", ruleOffer: RULE });
  await turn.respond(card.requestId, "allow", { saveRule: true });
  await changing;
  expect(await neverAsk()).toEqual([RULE]);
  expect((await turn.cards()).find(({ requestId }) => requestId === card.requestId)).toMatchObject({ answered: "allow", settingsChange: { applied: true }, ruleSaved: { rule: RULE } });
  secondAi("allow", "Your rule covers it.", null, RULE);
  await turn.calls(...change(true));
  expect((await turn.cards()).filter((one) => !one.answered)).toEqual([]);
  await api("POST", `/api/threads/${turn.bot.threadId}/card-rule`, { requestId: card.requestId, save: false });
  expect(await neverAsk()).toEqual([]);
  expect(await turn.now()).toMatchObject({ composio: true });
  secondAi("block", "No rule covers this.");
  for (const composio of [false, true]) {
    const { answer: again } = await turn.callsAsked(...change(composio)), asking = await turn.waiting();
    expect(asking.held).toContain("No rule covers this.");
    await turn.respond(asking.requestId, "allow");
    await again;
    expect(await turn.now()).toMatchObject({ composio });
  }
}, 60_000);

it("asks before an order an Ask first rule covers, with no Always allow, whatever the second AI decides", async () => {
  const RULE = "Anything that costs money";
  const turn = await turnOf("auto");
  await api("PATCH", "/api/config", { permissions: { rules: { askFirst: [RULE], neverAsk: [] } } });
  try {
    secondAi("allow", "You asked for it.", "Ordering from Acme", RULE);
    const buying = turn.calls("confirm_purchase", order("Acme", "$40.00")), card = await turn.waiting();
    expect(card).toMatchObject({ purchase: { merchant: "Acme" }, stoppedBy: "your-rule", askFirstRule: RULE });
    expect(card.ruleOffer).toBeUndefined();
    await turn.respond(card.requestId, "deny");
    expect(await buying).toMatchObject({ isError: true });
  } finally {
    await api("PATCH", "/api/config", { permissions: { rules: { askFirst: [], neverAsk: [] } } });
  }
}, 60_000);

it.each([
  { what: "an email", app: "gmail", action: "gmail_send_email", written: (body: string) => ({ receiver: ["anna@example.com"], subject: "Weekly report", body, body_type: "plain_text" }), edits: { to: ["anna@example.com"], subject: "Weekly report", body: "As the person wrote it" } },
  { what: "a message", app: "slack", action: "slack_post_message", written: (text: string) => ({ channel: "team", text }), edits: { text: "As the person wrote it" } },
  { what: "a post", app: "twitter", action: "create-tweet", written: (text: string) => ({ text }), edits: { text: "As the person wrote it" } },
])("sends $what as the person edited it on Always allow, lets the next one go under the rule, and asks again after Undo", async ({ app, action, written, edits }) => {
  const RULE = `Sending the weekly report with ${app} needs no question.`;
  const turn = await turnOf("auto", { composio: true }), before = apps.calls.length;
  const send = (text: string) => turn.calls("run_app_action", { app, action, input: written(text) }, "apps");
  const wentOut = () => apps.calls.slice(before).filter((call) => call.action === action).map((call) => JSON.stringify(call.input));
  const neverAsk = async () => (await api("GET", "/api/config")).permissions.rules.neverAsk;

  secondAi("block", "You have not seen this text.", RULE);
  const first = send("Report one"), card = await turn.waiting();
  expect(card).toMatchObject({ ruleOffer: RULE });
  await turn.respond(card.requestId, "allow", { saveRule: true, edits, ...(card.revision ? { revision: card.revision } : {}) });
  const said = await first;
  expect(said.isError, said.content![0]!.text).not.toBe(true);
  await expect.poll(wentOut, { timeout: 10_000 }).toEqual([expect.stringContaining("As the person wrote it")]);
  expect((await turn.cards())[0].ruleSaved).toEqual({ rule: RULE });
  expect(await neverAsk()).toEqual([RULE]);

  secondAi("allow", "Your rule covers it.", null, RULE);
  await send("Report two");
  expect(questions().at(-1)).toContain(RULE);
  expect(wentOut()).toEqual([expect.anything(), expect.stringContaining("Report two")]);
  expect((await turn.cards()).filter((one) => !one.answered)).toEqual([]);

  await api("POST", `/api/threads/${turn.bot.threadId}/card-rule`, { requestId: card.requestId, save: false });
  expect(await neverAsk()).toEqual([]);
  secondAi("block", "You have not seen this text.", RULE);
  const third = send("Report three"), again = await turn.waiting();
  expect(questions().at(-1)).not.toContain(RULE);
  expect(wentOut()).toHaveLength(2);
  await turn.respond(again.requestId, "deny");
  await third;
  expect(wentOut()).toHaveLength(2);
}, 60_000);
