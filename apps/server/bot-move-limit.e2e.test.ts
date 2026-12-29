import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { OWN_ONLY_HEADER } from "./device-bots/serve.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const POLL = { timeout: 60_000, interval: 250 };
const scratch = mkdtempSync(join(tmpdir(), "tako-move-limit-"));
const limitedFile = join(scratch, "limited.json");
const promptsFile = join(scratch, "prompts.jsonl");
const engine = (displayName: string) => ({
  driver: "claudeAgent", displayName, config: { cli: fileURLToPath(new URL("./testing/fake-claude-cli.ts", import.meta.url)) },
  environment: { FAKE_CLAUDE_LIMITED_FILE: limitedFile, FAKE_CLAUDE_PROMPTS: promptsFile, FAKE_CLAUDE_TOOL_CALLS: "[]" },
});

let linked: LinkedServers;
let laptopC: LinkedServer;
let desktopF: LinkedServer;

async function ok(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const response = await fetch(`${server.url}/api/${path}`, { method, headers: { [OWN_ONLY_HEADER]: "1", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  expect(response.status, `${method} ${path}: ${text}`).toBeLessThan(300);
  return JSON.parse(text);
}
type Bot = { id: string; threadId: string; modelSelection: { instanceId: string; model: string } };
const chat = async (server: LinkedServer, bot: Bot) => (await ok(server, "GET", `threads/${bot.threadId}/messages?limit=100`)).messages as any[];
const waitsForLimit = async (server: LinkedServer, bot: Bot) => (await chat(server, bot)).some((message) => message.tool?.limitHold);
const resumed = (request: string) => (existsSync(promptsFile) ? readFileSync(promptsFile, "utf8").split("\n") : []).filter((line) => line.includes("usage limit was reached") && line.includes(request)).length;
async function refusedByTheLimit(name: string, request: string, instanceId?: string): Promise<Bot> {
  const { bot } = await ok(laptopC, "POST", "bots", { name });
  if (instanceId) await ok(laptopC, "PATCH", `bots/${bot.id}`, { modelSelection: { ...bot.modelSelection, instanceId } });
  await ok(laptopC, "POST", `bots/${bot.id}/messages`, { text: request });
  await expect.poll(() => waitsForLimit(laptopC, bot), POLL).toBe(true);
  return bot;
}
async function moves(bot: Bot, from: LinkedServer, to: LinkedServer, staysBehind: unknown[] = []): Promise<void> {
  const plan = await ok(from, "GET", `device-moves/${bot.id}/plan?deviceId=${to.id}`);
  expect(plan.staysBehind).toEqual(staysBehind);
  await ok(from, "POST", `device-moves/${bot.id}`, { deviceId: to.id, confirm: plan.confirm });
  await expect.poll(async () => (await ok(from, "GET", `device-moves/${bot.id}`)).move?.state, POLL).toBe("moved");
}

beforeAll(async () => {
  linked = await launchLinkedServers(["laptop-c", "desktop-f"], { instances: { claude: engine("Fixture") }, env: { TAKO_TEST_LINK_CLOCK: "1" } });
  [laptopC, desktopF] = linked.servers as [LinkedServer, LinkedServer];
  await laptopC.stop();
  const config = join(laptopC.dataDir, "config.json");
  const saved = JSON.parse(readFileSync(config, "utf8"));
  writeFileSync(config, JSON.stringify({ ...saved, instances: { ...saved.instances, claudeWork: engine("Only here") } }));
  await laptopC.start();
}, 120_000);

afterAll(async () => {
  await linked?.close();
  await removeTempDir(scratch);
}, 60_000);

it("a turn waiting for a usage limit goes on once wherever its bot lives by then, never after it was stopped there, and is named first when it can't", async () => {
  writeFileSync(limitedFile, JSON.stringify({ status: "rejected", rateLimitType: "five_hour", resetsAt: Math.floor(Date.now() / 1000) + 20 }));
  const there = await refusedByTheLimit("Kestrel", "Write the garden report");
  const andBack = await refusedByTheLimit("Siskin", "Write the shed report");
  const stays = await refusedByTheLimit("Wren", "Write the pond report", "claudeWork");

  await moves(there, laptopC, desktopF);
  expect(await waitsForLimit(desktopF, there)).toBe(true);
  await moves(andBack, laptopC, desktopF);
  await moves(andBack, desktopF, laptopC);
  expect(await waitsForLimit(laptopC, andBack)).toBe(true);
  const stopped = await refusedByTheLimit("Finch", "Write the fence report");
  await moves(stopped, laptopC, desktopF);
  await ok(desktopF, "POST", `bots/${stopped.id}/interrupt`, { threadId: stopped.threadId });
  await moves(stopped, desktopF, laptopC);
  await moves(stays, laptopC, desktopF, [{ kind: "limitTurn", names: ["Write the pond report"] }, { kind: "model", names: [stays.modelSelection.model] }]);
  expect(await waitsForLimit(desktopF, stays)).toBe(false);

  expect(resumed("report")).toBe(0);
  rmSync(limitedFile);
  await expect.poll(() => [resumed("garden report"), resumed("shed report")], { ...POLL, timeout: 120_000 }).toEqual([1, 1]);
  await expect.poll(async () => (await chat(desktopF, there)).findLast((message) => message.role === "bot" && message.kind === "text")?.text, POLL).toBe("hello from fake claude");
  await expect.poll(async () => (await chat(laptopC, andBack)).findLast((message) => message.role === "bot" && message.kind === "text")?.text, POLL).toBe("hello from fake claude");
  const PAST_ANY_SECOND_WAKE_MS = 5_000;
  await new Promise((resolve) => setTimeout(resolve, PAST_ANY_SECOND_WAKE_MS));
  expect([resumed("garden report"), resumed("shed report"), resumed("pond report"), resumed("fence report")]).toEqual([1, 1, 0, 0]);
}, 270_000);
