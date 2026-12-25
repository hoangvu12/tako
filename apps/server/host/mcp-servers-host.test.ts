import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vite-plus/test";

import type { AppConfig } from "../config.ts";
import { mcpServerConfigHash } from "../mcp-app-catalog.ts";
import type { OwnMcpServers } from "../own-mcp-servers.ts";
import { createMcpServersHost, startCheckTimeout, urlServerAnswers } from "./mcp-servers-host.ts";

const NONE: OwnMcpServers = { servers: {}, entries: [] };
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const IRIS = { id: "iris", name: "Iris" }, PAUL = { id: "paul", name: "Paul" }, ROSA = { id: "rosa", name: "Rosa", mcpServers: [] as string[] };
const NOTES_ONLY = { id: "nina", name: "Nina", toolScope: { allow: ["mcp:notes:*"] } }, NO_SERVERS = { id: "otto", name: "Otto" };

function script(data: string, ...parts: string[]): string {
  const path = join(data, ...parts);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, "import mcp\n");
  return path;
}

function setup(options: { data?: string; bots?: Array<{ id: string; name: string; mcpServers?: string[]; toolScope?: unknown }>; checksUrl?: (name: string) => boolean; own?: OwnMcpServers; signedIn?: string[] } = {}) {
  const waiting = new Set<string>();
  const data = options.data ?? mkdtempSync(join(tmpdir(), "dusk-mcp-host-"));
  if (!options.data) dirs.push(data);
  const cfg: AppConfig = {
    mcpServers: {
      "sketch-suite": { command: "/usr/bin/python3", args: [script(data, "task-workspaces", "iris", "t1", "native-sketch", "server.py")], enabled: true },
      blender: { command: "/usr/bin/python3", args: [script(data, "task-workspaces", "iris", "t2", "blender-mcp", "server.py")], enabled: true },
      "blender-own": { command: "/usr/bin/python3", args: [script(data, "workspaces", "iris", "tools", "blender-mcp", "server.py")], enabled: true },
      notes: { command: "npx", args: ["-y", "@x/notes-mcp"], enabled: true },
      broken: { command: "/usr/bin/false", args: [], enabled: true },
    },
  } as AppConfig;
  const told: Array<{ text: string; about: string }> = [];
  const started: string[] = [];
  const host = createMcpServersHost({
    dataDir: data,
    cfg: () => cfg,
    persist: (next) => { cfg.mcpServers = next; },
    bots: () => options.bots ?? [IRIS, PAUL, ROSA, NOTES_ONLY, NO_SERVERS],
    startsServers: (botId) => botId !== NO_SERVERS.id,
    tell: (text, about) => told.push({ text, about: about.id }),
    own: () => options.own ?? NONE, authState: (name) => (waiting.has(name) ? "needs-sign-in" : options.signedIn?.includes(name) ? "signed-in" : "none"), signInRefused: (name) => void waiting.add(name),
    ...(options.checksUrl ? { checksUrl: (name: string) => options.checksUrl!(name) } : {}),
    // The image's python has no `mcp` module: these start only in Iris's own box, where it is installed.
    start: async (name, server, botId) => {
      started.push(`${name}:${botId}`);
      if (name === "broken" || name === "down") return { ok: false, error: "The server stopped before the MCP handshake finished." };
      return "command" in server && server.command === "/usr/bin/python3" && botId !== "iris" ? { ok: false, error: "No module named 'mcp'" } : { ok: true };
    },
  });
  return { cfg, host, told, started, data };
}

it("starts a bot's own servers for that bot only, and keeps them out of every other bot's turns", async () => {
  const { cfg, host, told, started } = setup();
  for (const name of ["sketch-suite", "blender", "blender-own"]) Object.assign(cfg.mcpServers![name]!, { bot: "iris" });
  host.boot();
  await host.health.settled();
  expect(told).toEqual([
    { text: "The Broken tool doesn't start, so it's off for now. It comes back on its own once it starts.", about: "iris" },
  ]);
  expect(Object.keys(host.mounted(IRIS)).sort()).toEqual(["blender", "blender-own", "notes", "sketch-suite"]);
  expect(Object.keys(host.mounted(PAUL)).sort()).toEqual(["notes"]);
  expect(host.mounted(ROSA), "a bot given no servers gets none").toEqual({});
  expect(started.sort(), "Iris's own servers are started for Iris only, every bot's once for all").toEqual(["blender-own:iris", "blender:iris", "broken:iris", "notes:iris", "sketch-suite:iris"]);
  expect(host.off(PAUL)).toEqual([{ name: "broken", error: "The server stopped before the MCP handshake finished." }]);
  expect(host.off(NOTES_ONLY), "a bot whose tool selection never reaches it is not told about it").toEqual([]);
  expect(host.health.offFor("broken"), "nor a bot whose AI starts no servers").toEqual(["iris", "paul"]);

  host.boot();
  await host.health.settled();
  expect(told, "a second start says nothing new").toHaveLength(1);
  host.botDeleted("iris");
  expect(Object.keys(cfg.mcpServers!).sort()).toEqual(["broken", "notes"]);
});

it("tests a command server as its bot's turns start it, from that bot's own folder, and any other as any bot's", () => {
  const { host, data } = setup();
  expect(host.probeAs({})).toEqual({});
  expect(host.probeAs({ bot: "paul" })).toEqual({ id: "paul", cwd: data });
  mkdirSync(join(data, "workspaces", "iris"), { recursive: true });
  expect(host.probeAs({ bot: "iris" })).toEqual({ id: "iris", cwd: join(data, "workspaces", "iris") });
});

it("a restart, or turning a server off and on, shows in what the next turn starts, so an engine that kept the old process replaces it", async () => {
  const { cfg, host } = setup({ bots: [PAUL] });
  host.boot();
  await host.health.settled();
  const notes = () => host.mounted(PAUL).notes as { env: Record<string, string> };
  const fresh = JSON.stringify(host.mounted(PAUL).notes);
  expect(notes().env.DUSK_MCP_RESTART).toBeUndefined();

  host.health.changed("notes");
  const restarted = JSON.stringify(host.mounted(PAUL).notes);
  expect(restarted).not.toBe(fresh);
  expect(mcpServerConfigHash(JSON.parse(restarted)), "still the server the apps catalog learned").toBe(mcpServerConfigHash(JSON.parse(fresh)));

  const entry = cfg.mcpServers!.notes as { enabled: boolean };
  entry.enabled = false;
  host.health.changed("notes");
  entry.enabled = true;
  host.health.changed("notes");
  expect(JSON.stringify(host.mounted(PAUL).notes), "off and on in one turn leaves the config the same").not.toBe(restarted);
  expect(JSON.stringify(host.mounted(PAUL).blender)).toBe(JSON.stringify(host.mounted(PAUL).blender));
});

it("leaves servers reached by URL alone", async () => {
  const { cfg, host } = setup({ bots: [PAUL] });
  cfg.mcpServers!.linear = { type: "http", url: "https://mcp.linear.app/mcp", headers: {}, enabled: true };
  host.health.changed("linear");
  expect(host.mounted(PAUL).linear).toEqual({ type: "http", url: "https://mcp.linear.app/mcp", headers: {} });
});

it("leaves a URL server that does not answer out of turns and says so once; one with a sign-in or its own app is never checked", async () => {
  const { cfg, host, told, started } = setup({ bots: [PAUL], checksUrl: (name) => name !== "signed" });
  cfg.mcpServers = {
    docs: { type: "http", url: "https://docs.example/mcp", headers: {}, enabled: true },
    down: { type: "http", url: "https://down.example/mcp", headers: {}, enabled: true },
    signed: { type: "http", url: "https://signed.example/mcp", headers: {}, enabled: true },
    registered: { type: "http", url: "https://registered.example/mcp", headers: {}, oauth: { clientId: "app" }, enabled: true },
    elsewhere: { type: "http", url: "https://elsewhere.example/mcp", headers: {}, enabled: true, runsOn: { environmentId: "e", label: "Laptop" } },
  };
  host.boot();
  await host.health.settled();
  expect(started.sort()).toEqual(["docs:paul", "down:paul"]);
  expect(Object.keys(host.mounted(PAUL)).sort()).toEqual(["docs", "registered", "signed"]);
  expect(host.off(PAUL)).toEqual([{ name: "down", error: "The server stopped before the MCP handshake finished." }]);
  expect(told).toEqual([{ text: "The Down tool doesn't start, so it's off for now. It comes back on its own once it starts.", about: "paul" }]);
  await host.prepare(PAUL);
  expect(started, "a failed check is not repeated before every turn").toHaveLength(2);
});

it("counts a URL server as up when it answers, even to refuse its keys, and as down when it is unreachable or silent", async () => {
  const servers: Server[] = [];
  const listen = async (handler: Parameters<typeof createServer>[1]) => {
    const server = createServer(handler);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  };
  try {
    const refusing = await listen((_req, res) => { res.writeHead(401).end(); });
    const silent = await listen(() => {});
    const missing = await listen((_req, res) => { res.writeHead(404).end(); });
    const closed = await listen(() => {});
    await new Promise<void>((resolve) => servers.pop()!.close(() => resolve()));
    expect(await urlServerAnswers({ type: "http", url: refusing, headers: { authorization: "Bearer wrong" } })).toEqual({ ok: true, refused: true });
    expect(await urlServerAnswers({ type: "http", url: silent, headers: {} }, 300)).toEqual({ ok: false, error: "The server did not answer in time." });
    expect(await urlServerAnswers({ type: "http", url: closed, headers: {} })).toEqual({ ok: false, error: "Could not reach this address. Check the URL and your network." });
    expect(await urlServerAnswers({ type: "http", url: missing, headers: {} })).toEqual({ ok: false, error: "The server answered HTTP 404. Check the address and headers." });
  } finally {
    for (const server of servers) server.closeAllConnections();
    await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  }
});

it("a package runner's first check waits for its download; any other program's keeps the short wait", () => {
  for (const command of ["uvx", "npx", "/opt/homebrew/bin/uvx", "npx.cmd"]) expect(startCheckTimeout(command), command).toBe(120_000);
  for (const command of ["node", "python3", "/usr/local/bin/my-server"]) expect(startCheckTimeout(command), command).toBeUndefined();
});

const OWN: OwnMcpServers = {
  servers: {
    files: { source: "cursor", spec: { command: "files-mcp", args: [], env: { KEY: "files-key" } } },
    docs: { source: "codex", spec: { type: "http", url: "https://docs.example.com/mcp", headers: { Authorization: "Bearer docs-key" } } },
    down: { source: "claudeCode", spec: { command: "down-mcp", args: [], env: {} } },
    keyless: { source: "claudeCode", spec: "value-missing" },
  },
  entries: [
    { source: "claudeCode", theirName: "down", name: "down", runsSameServer: true },
    { source: "claudeCode", theirName: "Files At Home", name: "files", runsSameServer: true },
    { source: "cursor", theirName: "files", name: "files", runsSameServer: true },
    { source: "codex", theirName: "docs", name: "docs", runsSameServer: true },
    { source: "codex", theirName: "notes", name: "notes", runsSameServer: false },
  ],
};
const QUINN = { id: "quinn", name: "Quinn", mcpServers: [] as string[], mcpServersOff: ["docs"] }, SAGE: { id: string; name: string; mcpServers: string[]; mcpServersOff?: string[] } = { id: "sage", name: "Sage", mcpServers: [] };

it("gives every bot the servers of the person's AI apps that start, but the ones off for it, and no turn waits for them", async () => {
  const { host, told } = setup({ bots: [QUINN, SAGE], own: OWN, checksUrl: () => true });
  await host.prepare(SAGE);
  expect(host.mounted(SAGE), "not checked yet").toEqual({});
  await host.health.settled();
  expect(Object.keys(host.mounted(SAGE)).sort()).toEqual(["docs", "files"]);
  expect(Object.keys(host.mounted(QUINN))).toEqual(["files"]);
  expect(told).toEqual([]);
});

it("lists them with where they come from and why one doesn't work, and none of what they hold", async () => {
  const { host } = setup({ bots: [QUINN, SAGE], own: OWN, checksUrl: () => true });
  host.boot();
  await host.health.settled();
  const listed = [
    { name: "files", source: "cursor", startedBy: ["cursorAgent"] }, { name: "docs", source: "codex" },
    { name: "down", source: "claudeCode", problem: "not-starting" }, { name: "keyless", source: "claudeCode", problem: "value-missing" },
  ];
  expect(host.ownRows()).toEqual(listed);
  expect(setup({ own: OWN, signedIn: ["docs"] }).host.ownRows()[1]).toEqual({ name: "docs", source: "codex", signedIn: true });
  expect(host.ownForBot(QUINN, "claudeAgent").map(({ name, on }) => [name, on])).toEqual([["files", true], ["docs", false], ["down", true], ["keyless", true]]);
  expect(host.ownForBot({ mcpServersOff: ["files"] }, "cursorAgent")[0], "Cursor starts what is in its own file").toEqual({ name: "files", source: "cursor", on: true, startedByItsEngine: true });
});

it("a guest's turn gets none of them, and a thread for another computer's bot gets this one's but those off for the bot", () => {
  const { host } = setup({ bots: [QUINN, SAGE], own: OWN });
  const names = (bot: Parameters<typeof host.mounted>[0]) => Object.keys(host.mounted(bot));
  const all = Object.keys(OWN.servers);
  expect(host.turnBot(SAGE, { guest: true }).mcpServersOff).toEqual(all);
  expect(host.withoutOwnMcpServers(SAGE).mcpServersOff).toEqual(all);
  expect(names(host.withoutOwnMcpServers(SAGE))).toEqual([]);
  expect(host.turnBot({ ...SAGE, mcpServers: ["notes"] }, { guest: false, carried: { mcpServersOff: ["docs"] } })).toEqual({ ...SAGE, mcpServers: [], mcpServersOff: ["docs"] });
  expect(host.turnBot(SAGE, { guest: false, carried: {} }).mcpServersOff, "a task that is no bot's").toEqual(all);
});

it("tells Codex which of its own entries are off for the bot, and Claude the names its servers go by here", () => {
  const { host } = setup({ bots: [QUINN], own: OWN });
  expect(host.turnFields(QUINN)).toEqual({
    ownMcpNames: ["files", "docs", "down", "keyless"],
    codexMcpEntries: [{ theirName: "docs", on: false, standsFor: "docs" }, { theirName: "notes", on: false }],
    claudeMcpNames: [["Files At Home", "files"]],
  });
  expect(host.turnFields({ ...QUINN, mcpServers: undefined, mcpServersOff: undefined }).codexMcpEntries!.map((entry) => entry.on)).toEqual([true, true]);
  expect(host.turnFields(SAGE, { files: {} }).ownMcpNames, "the bot's computer sent its own files server").toEqual(["docs", "down", "keyless"]);
});
