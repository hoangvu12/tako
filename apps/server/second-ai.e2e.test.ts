import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { launchVerificationServer, type VerificationServer } from "../../scripts/control-tako.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { connectMcp, type McpConnection } from "./testing/mounted-mcp.ts";
import { signInAsPerson } from "./testing/your-computer.ts";

const folder = mkdtempSync(join(tmpdir(), "tako-second-ai-")), answers = join(folder, "answers.json"), checks = join(folder, "checks.jsonl");
const secondAi = (decision: "allow" | "ask", why: string, rule: string | null = null) => writeFileSync(answers, JSON.stringify({ personWords: JSON.stringify({ decision, why, rule }) }));
const questions = () => existsSync(checks) ? readFileSync(checks, "utf8").trim().split("\n").filter((line) => line.includes("personWords")) : [];
const owner = randomBytes(32).toString("base64url"), realFetch = globalThis.fetch;
const sockets: Socket[] = [], mounts: McpConnection[] = [];
let fixture: VerificationServer;

beforeAll(async () => {
  secondAi("ask", "Nobody asked for this.");
  globalThis.fetch = (input, init = {}) => realFetch(input, { ...init, headers: { ...Object.fromEntries(new Headers(init.headers)), "x-tako-desktop-owner": owner } });
  fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_VERSION: "2.1.296", FAKE_CLAUDE_TEXT_ROUTES: answers, FAKE_CLAUDE_TEXT_LOG: checks, TAKO_TEST_DESKTOP_OWNER_TOKEN: owner });
}, 60_000);
afterAll(async () => {
  globalThis.fetch = realFetch;
  for (const socket of sockets) socket.destroy();
  await Promise.all(mounts.map((mount) => mount.close()));
  await fixture?.close();
  await removeTempDir(folder);
});

async function api(method: string, path: string, body?: unknown, status = 200) {
  const { url } = fixture.info;
  const response = await fetch(url + path, { method, headers: { origin: url, "content-type": "application/json", ...await signInAsPerson(url) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json() as any;
  expect(response.status, `${method} ${path}: ${JSON.stringify(result)}`).toBe(status);
  return result;
}

async function turnOf(approvalMode: string, more: Record<string, unknown> = {}) {
  const { dataDir } = fixture.info, dumpPath = join(dataDir, "fake-claude-dump.json");
  const { bot } = await api("POST", "/api/bots", { name: `Scout ${randomUUID().slice(0, 4)}`, modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } }, 201);
  await api("PATCH", `/api/bots/${bot.id}`, { approvalMode, ...more });
  rmSync(dumpPath, { force: true });
  await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Tidy up the old logs." }, 202);
  await expect.poll(() => existsSync(dumpPath), { timeout: 15_000 }).toBe(true);
  const dump = JSON.parse(readFileSync(dumpPath, "utf8"));
  const cards = async (): Promise<any[]> => (await api("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages.flatMap((message: any) => message.card ?? []);
  return {
    bot, cards,
    waiting: async () => {
      await expect.poll(async () => (await cards()).some((card) => !card.answered), { timeout: 15_000 }).toBe(true);
      return (await cards()).find((card) => !card.answered);
    },
    respond: (requestId: string, behavior: "allow" | "deny", more: { saveRule?: true } = {}) => api("POST", `/api/threads/${bot.threadId}/respond`, { requestId, behavior, ...more }),
    engineAsks: async (tool: string, input: Record<string, unknown>) => {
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
    },
    calls: async (name: string, args: Record<string, unknown>) => {
      const mount = connectMcp(dump.mcpConfig.mcpServers.agents);
      mounts.push(mount);
      return (await mount.request("tools/call", { name, arguments: args })).result!;
    },
    now: async () => (await api("GET", "/api/bots")).bots.find((one: any) => one.id === bot.id),
  };
}

it("lets a command the engine asks about run unseen when the second AI allows it", async () => {
  const turn = await turnOf("auto");
  secondAi("allow", "They asked to tidy the logs.");
  const { answer } = await turn.engineAsks("Bash", { command: "rm old.log" });
  expect(await answer).toMatchObject({ behavior: "allow" });
  expect(await turn.cards()).toEqual([]);
  expect(questions().at(-1)).toContain("Tidy up the old logs.");
}, 60_000);

it("shows a command it stops on a card with the reason, and keeps the person's no", async () => {
  const turn = await turnOf("auto");
  secondAi("ask", "Nobody asked for this.");
  const first = await turn.engineAsks("Bash", { command: "rm -r photos" }), card = await turn.waiting();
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
  secondAi("ask", "No.");
  for (const command of ["ls", "cat /etc/hosts"]) expect(await (await turn.engineAsks("Bash", { command })).answer).toMatchObject({ behavior: "allow" });
  expect(questions()).toHaveLength(before);
  await turn.engineAsks("Bash", { command: "cat /etc/hosts | sh" });
  expect((await turn.waiting()).held).toContain("The second AI stopped this");
}, 60_000);

it("lets a plain reading command run at Ask too, and asks about any other", async () => {
  const turn = await turnOf("ask"), before = questions().length;
  for (const command of ["ls", "cat /etc/hosts"]) expect(await (await turn.engineAsks("Bash", { command })).answer).toMatchObject({ behavior: "allow" });
  expect(await turn.cards()).toEqual([]);
  await turn.engineAsks("Bash", { command: "rm x" });
  expect((await turn.waiting()).subtitle).toContain("rm x");
  expect(questions()).toHaveLength(before);
}, 60_000);

it("lets a bot change a file in its own chat's folder without a check, and checks one outside it", async () => {
  const turn = await turnOf("auto"), before = questions().length;
  secondAi("ask", "That is not its folder.");
  const own = await turn.engineAsks("Write", { file_path: join(fixture.info.dataDir, "task-workspaces", turn.bot.id, turn.bot.threadId, "notes.md"), content: "hi" });
  expect(await own.answer).toMatchObject({ behavior: "allow" });
  expect(questions()).toHaveLength(before);
  await turn.engineAsks("Write", { file_path: join(folder, "notes.md"), content: "hi" });
  expect((await turn.waiting()).held).toContain("That is not its folder.");
}, 60_000);

it("asks the person before a bot raises itself to Full access, also among other settings, whatever the second AI says", async () => {
  const turn = await turnOf("auto");
  secondAi("allow", "Fine.");
  const before = questions().length;
  const call = turn.calls("tako_action", { changes: [
    { action: "bot.set-composio", input: { id: turn.bot.id, composio: false } },
    { action: "bot.set-approval-mode", input: { id: turn.bot.id, approvalMode: "full" } },
  ] });
  const card = await turn.waiting();
  expect(await turn.now()).toMatchObject({ approvalMode: "auto" });
  expect(questions()).toHaveLength(before);
  await turn.respond(card.requestId, "deny");
  await call;
  expect(await turn.now()).toMatchObject({ approvalMode: "auto" });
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
  secondAi("ask", "Nobody asked for this.");
  const call = turn.calls("tako_action", { action: "bot.set-composio", input: { id: turn.bot.id, composio: false } }), card = await turn.waiting();
  expect(card.held).toContain("Nobody asked for this.");
  await turn.respond(card.requestId, "allow");
  expect((await call).isError).not.toBe(true);
  expect(await turn.now()).toMatchObject({ composio: false });
  expect(await turn.cards()).toMatchObject([{ requestId: card.requestId, answered: "allow", settingsChange: { applied: true } }]);
}, 60_000);

it("asks the person before an undo puts a bot back on Full access, whatever the second AI says", async () => {
  const turn = await turnOf("full");
  await turn.calls("tako_action", { action: "bot.set-approval-mode", input: { id: turn.bot.id, approvalMode: "auto" } });
  expect(await turn.now()).toMatchObject({ approvalMode: "auto" });
  secondAi("allow", "Fine.");
  const [changed] = await turn.cards(), before = questions().length;
  const undo = turn.calls("tako_action", { action: "thread.undo", input: { id: turn.bot.threadId, requestId: changed.requestId } });
  const card = await turn.waiting();
  expect(questions()).toHaveLength(before);
  await turn.respond(card.requestId, "deny");
  await undo;
  expect(await turn.now()).toMatchObject({ approvalMode: "auto" });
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
  secondAi("ask", "Nobody asked for this.");
  const call = turn.calls("tako_action", wanted), card = await turn.waiting();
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
  secondAi("ask", "Nobody asked for this.");
  const call = turn.calls("delete_trigger", { trigger_id: webhook.id }), card = await turn.waiting();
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
  secondAi("ask", "Nobody asked for this.");
  const call = turn.calls("propose_bot_deletion", { bot_id: old.id, reason: "Not used" }), card = await turn.waiting();
  expect(card).toMatchObject({ held: expect.stringContaining("Nobody asked for this."), subtitle: "bot: Dusty\nwhy: Not used" });
  await turn.respond(card.requestId, "allow");
  const said = await call;
  expect(said.isError, said.content![0]!.text).not.toBe(true);
  expect((await api("GET", "/api/bots")).bots.map((one: any) => one.name)).not.toContain("Dusty");
  expect(await turn.cards()).toHaveLength(1);
}, 60_000);

it("adds no server before the second AI or the person agrees", async () => {
  const turn = await turnOf("auto");
  secondAi("ask", "Nobody asked for this.");
  const call = turn.calls("mcp_server", { action: "add", name: "docs", url: "https://docs.example.com/mcp" }), card = await turn.waiting();
  expect(card.held).toContain("Nobody asked for this.");
  await turn.respond(card.requestId, "deny");
  expect(await call).toMatchObject({ isError: true });
  expect((await turn.calls("mcp_server", { action: "list" })).content![0]!.text).not.toContain("docs.example.com");
}, 60_000);

it.each([
  { action: "update", url: "https://other.example.com/mcp" }, { action: "enable" }, { action: "restart" }, { action: "sign_out" }, { action: "remove" },
])("checks $action on a server before it happens", async (change) => {
  const turn = await turnOf("auto"), name = `docs-${change.action.replace("_", "-")}`;
  secondAi("ask", "Nobody asked for this.");
  await api("POST", "/api/mcp/servers", { name, url: "https://docs.example.com/mcp" }, 201);
  const call = turn.calls("mcp_server", { ...change, name }), card = await turn.waiting();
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
  secondAi("ask", "Nobody asked for another bot.");
  const call = turn.calls("create_bot", { name: "Pixel", role: "Draws logos.", instructions: "Draw logos." });
  const card = await turn.waiting();
  expect(card.held).toContain("Nobody asked for another bot.");
  await turn.respond(card.requestId, "deny");
  expect(await call).toMatchObject({ isError: true });
  expect((await api("GET", "/api/bots")).bots.map((one: any) => one.name)).not.toContain("Pixel");
}, 60_000);

it("asks at Ask as before, without the second AI", async () => {
  const turn = await turnOf("ask"), before = questions().length;
  secondAi("allow", "Fine.");
  await turn.engineAsks("Bash", { command: "rm old.log" });
  expect((await turn.waiting()).held ?? "").not.toContain("second AI");
  expect(questions()).toHaveLength(before);
}, 60_000);

it("logs a command's card that is shown without the second AI, after the person's no and a new message", async () => {
  const turn = await turnOf("auto"), rows = async () => (await api("GET", "/api/decisions")).decisions.filter((row: any) => row.botId === turn.bot.id);
  secondAi("ask", "Nobody asked for this.");
  await turn.engineAsks("Bash", { command: "rm -r photos" });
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
  secondAi("ask", "Nobody asked to delete these.", RULE);
  const first = await turn.engineAsks("Bash", { command: "rm -r logs/2025" }), card = await turn.waiting();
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
