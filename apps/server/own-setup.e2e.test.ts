import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { runControlDusk } from "../../scripts/control-dusk.ts";
import { startFakePostiz, type FakePostiz } from "./testing/fake-postiz.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const FAKE_MCP = fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url));
const command = { command: process.execPath, args: ["--experimental-strip-types", FAKE_MCP] };
const KEY = "key-in-the-persons-own-file";
const RULE = "End every reply with the word PINEAPPLE.";

let linked: LinkedServers;
let laptop: LinkedServer;
let provider: FakePostiz;
let writer: { id: string; threadId: string };

async function api(path: string, method = "GET", body?: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(`${laptop.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}

async function writerTurn(): Promise<{ systemPrompt: string; mounted: string[] }> {
  await runControlDusk(["send", "--bot", writer.id, "--task", writer.threadId, "--text", "Write the notes", "--url", laptop.url]);
  await runControlDusk(["wait", "--bot", writer.id, "--task", writer.threadId, "--timeout", "60", "--url", laptop.url]);
  const dump = JSON.parse(readFileSync(join(laptop.dataDir, "fake-claude-dump.json"), "utf8")) as { systemPrompt: string; mcpConfig: { mcpServers: Record<string, unknown> } };
  return { systemPrompt: dump.systemPrompt, mounted: Object.keys(dump.mcpConfig.mcpServers).filter((name) => ["journal", "files", "calendar", "old-key"].includes(name)).sort() };
}

beforeAll(async () => {
  provider = await startFakePostiz();
  linked = await launchLinkedServers(["laptop"]);
  laptop = linked.servers[0]!;
  await runControlDusk(["new-bot", "--name", "Writer", "--url", laptop.url]);
  writer = (await api("/api/bots?messages=0")).body.bots.find((bot: { name: string }) => bot.name === "Writer");
  await laptop.stop();
  mkdirSync(join(laptop.dataDir, ".claude"), { recursive: true });
  mkdirSync(join(laptop.dataDir, ".cursor"), { recursive: true });
  writeFileSync(join(laptop.dataDir, ".claude", "CLAUDE.md"), `${RULE}\n`);
  writeFileSync(join(laptop.dataDir, ".claude.json"), JSON.stringify({ mcpServers: { journal: { ...command, env: { KEY } } } }));
  writeFileSync(join(laptop.dataDir, ".cursor", "mcp.json"), JSON.stringify({ mcpServers: { files: command, "same-journal": { ...command, env: { KEY } },
    calendar: { url: `${provider.url}/mcp-oauth-dynamic` },
    "old-key": { url: `${provider.url}/mcp-oauth-dynamic?key=old`, headers: { Authorization: "Bearer old" } },
  } }));
  const config = JSON.parse(readFileSync(join(laptop.dataDir, "config.json"), "utf8"));
  writeFileSync(join(laptop.dataDir, "config.json"), JSON.stringify({ ...config, features: { ...config.features, claudeUserMcp: false } }));
  writeFileSync(join(laptop.dataDir, "app-settings.json"), JSON.stringify({ claudeUserMcp: false, claudeUserSetup: false }));
  await laptop.start();
}, 120_000);

afterAll(async () => { await linked?.close(); await provider?.close(); });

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

it("a server from an AI app that asks for a sign-in is left out until the person signs in to it here, and one that refuses its own key is not signed in to", async () => {
  const row = async (name: string) => (await api("/api/mcp/servers")).body.own.find((server: { name: string }) => server.name === name);
  await expect.poll(() => row("calendar"), { timeout: 60_000 }).toEqual({ name: "calendar", source: "cursor", startedBy: ["cursorAgent"], problem: "sign-in" });
  await expect.poll(async () => (await writerTurn()).mounted, { timeout: 60_000 }).toContain("old-key");
  expect(await row("old-key")).toEqual({ name: "old-key", source: "cursor", startedBy: ["cursorAgent"] });
  expect((await writerTurn()).mounted).not.toContain("calendar");

  const started = await api("/api/mcp/servers/calendar/sign-in", "POST", {});
  expect(started.status).toBe(200);
  expect((await fetch(started.body.auth.authorizationUrl)).status).toBe(200);
  await expect.poll(() => row("calendar"), { timeout: 20_000 }).toEqual({ name: "calendar", source: "cursor", startedBy: ["cursorAgent"], signedIn: true });
  expect((await writerTurn()).mounted).toContain("calendar");
}, 180_000);

it("a Claude bot that had every Claude Code server off under the old switch still has them off after the update, and one switched on later stays on", async () => {
  const journal = async () => (await api(`/api/bots/${writer.id}/mcp-servers`)).body.own.find((server: { name: string }) => server.name === "journal");
  const restart = async () => { await laptop.stop(); await laptop.start(); };
  expect((await api(`/api/bots/${writer.id}`, "PATCH", { mcpServers: [], mcpServersOff: null })).status).toBe(200);
  await laptop.stop();
  writeFileSync(join(laptop.dataDir, "app-settings.json"), JSON.stringify({ claudeUserMcp: true, claudeUserSetup: false }));
  await laptop.start();
  expect(await journal()).toMatchObject({ on: false });
  await expect.poll(async () => (await writerTurn()).mounted, { timeout: 60_000 }).toContain("old-key");
  expect((await writerTurn()).mounted).not.toContain("journal");

  await restart();
  expect(await journal()).toMatchObject({ on: false });
  expect((await api(`/api/bots/${writer.id}`, "PATCH", { mcpServersOff: null })).status).toBe(200);
  await restart();
  expect(await journal()).toMatchObject({ on: true });
  await expect.poll(async () => (await writerTurn()).mounted, { timeout: 60_000 }).toContain("journal");
}, 240_000);
