import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { runControlDusk } from "../../scripts/control-dusk.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const FAKE_MCP = fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url));
const command = { command: process.execPath, args: ["--experimental-strip-types", FAKE_MCP] };
const KEY = "key-in-the-persons-own-file";
const RULE = "End every reply with the word PINEAPPLE.";

let linked: LinkedServers;
let laptop: LinkedServer;
let writer: { id: string; threadId: string };

async function api(path: string, method = "GET", body?: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(`${laptop.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}

async function writerTurn(): Promise<{ systemPrompt: string; mounted: string[] }> {
  await runControlDusk(["send", "--bot", writer.id, "--task", writer.threadId, "--text", "Write the notes", "--url", laptop.url]);
  await runControlDusk(["wait", "--bot", writer.id, "--task", writer.threadId, "--timeout", "60", "--url", laptop.url]);
  const dump = JSON.parse(readFileSync(join(laptop.dataDir, "fake-claude-dump.json"), "utf8")) as { systemPrompt: string; mcpConfig: { mcpServers: Record<string, unknown> } };
  return { systemPrompt: dump.systemPrompt, mounted: Object.keys(dump.mcpConfig.mcpServers).filter((name) => ["journal", "files"].includes(name)).sort() };
}

beforeAll(async () => {
  linked = await launchLinkedServers(["laptop"]);
  laptop = linked.servers[0]!;
  await runControlDusk(["new-bot", "--name", "Writer", "--url", laptop.url]);
  writer = (await api("/api/bots?messages=0")).body.bots.find((bot: { name: string }) => bot.name === "Writer");
  await laptop.stop();
  mkdirSync(join(laptop.dataDir, ".claude"), { recursive: true });
  mkdirSync(join(laptop.dataDir, ".cursor"), { recursive: true });
  writeFileSync(join(laptop.dataDir, ".claude", "CLAUDE.md"), `${RULE}\n`);
  writeFileSync(join(laptop.dataDir, ".claude.json"), JSON.stringify({ mcpServers: { journal: { ...command, env: { KEY } } } }));
  writeFileSync(join(laptop.dataDir, ".cursor", "mcp.json"), JSON.stringify({ mcpServers: { files: command, "same-journal": { ...command, env: { KEY } } } }));
  const config = JSON.parse(readFileSync(join(laptop.dataDir, "config.json"), "utf8"));
  writeFileSync(join(laptop.dataDir, "config.json"), JSON.stringify({ ...config, features: { ...config.features, claudeUserMcp: false } }));
  writeFileSync(join(laptop.dataDir, "app-settings.json"), JSON.stringify({ claudeUserMcp: false, claudeUserSetup: false }));
  await laptop.start();
}, 120_000);

afterAll(async () => { await linked?.close(); });

it("a Claude bot follows the person's own CLAUDE.md and has their AI apps' MCP servers, whatever the old switches said, until one is turned off for it", async () => {
  await expect.poll(async () => (await writerTurn()).mounted, { timeout: 60_000 }).toContain("journal");
  expect((await writerTurn()).systemPrompt).toContain(RULE);

  const listed = (await api("/api/mcp/servers")).body;
  expect(listed.own.map((server: { name: string; source: string }) => [server.name, server.source])).toContainEqual(["journal", "claudeCode"]);
  const ofBot = async () => (await api(`/api/bots/${writer.id}/mcp-servers`)).body;
  expect((await ofBot()).startsOwnFile).toBe(false);
  expect(JSON.stringify([listed, await ofBot()])).not.toContain(KEY);

  expect((await api(`/api/bots/${writer.id}`, "PATCH", { mcpServersOff: ["journal"] })).status).toBe(200);
  expect((await writerTurn()).mounted).not.toContain("journal");
  expect((await ofBot()).own).toContainEqual({ name: "journal", source: "claudeCode", on: false });
  expect((await api(`/api/bots/${writer.id}`, "PATCH", { mcpServersOff: null })).status).toBe(200);
  expect((await writerTurn()).mounted).toContain("journal");
}, 180_000);
