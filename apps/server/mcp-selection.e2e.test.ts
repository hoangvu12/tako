import { request } from "node:http";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";

const FAKE_MCP = fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url));
const command = { command: process.execPath, args: ["--experimental-strip-types", FAKE_MCP] };
type Bot = { id: string; threadId: string; mcpServers?: string[] };
type Dump = { pid: number; systemPrompt: string | null; mcpConfig: { mcpServers: Record<string, unknown> } };

async function withFixture(mode: string, run: (helpers: {
  api: (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: any }>;
  control: (args: string[]) => Promise<any>;
  dump: () => Promise<Dump>;
  clearDump: () => void;
  url: string;
}) => Promise<void>) {
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: mode });
  try {
    await run({
      url: fixture.info.url,
      api: async (method, path, body, headers = {}) => {
        const response = await fetch(`${fixture.info.url}${path}`, {
          method, headers: { "content-type": "application/json", ...headers },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        return { status: response.status, body: await response.json() };
      },
      control: (args) => runControlTako([...args, "--url", fixture.info.url]),
      dump: async () => {
        await expect.poll(() => existsSync(fixture.fixtureDumpPath), { timeout: 15_000 }).toBe(true);
        const dump = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as Dump;
        return dump;
      },
      clearDump: () => rmSync(fixture.fixtureDumpPath, { force: true }),
    });
  } finally {
    await fixture.close();
    expect(existsSync(fixture.info.dataDir)).toBe(false);
  }
}

it("imports atomically and mounts the selected MCP servers in fresh sessions", async () => {
  await withFixture("happy", async ({ api, control, dump, clearDump }) => {
    const secret = "fixture-only-mcp-secret";
    const imported = await api("POST", "/api/mcp/servers/import", { json: JSON.stringify({ mcpServers: {
      notes: { ...command, enabled: true, env: { TOKEN: secret } },
      constructor: command,
    } }) });
    expect(imported.status).toBe(201);
    expect(imported.body.servers).toEqual([
      expect.objectContaining({ name: "notes", enabled: false, envKeys: ["TOKEN"] }),
      expect.objectContaining({ name: "constructor", enabled: false, envKeys: [] }),
    ]);
    expect(JSON.stringify(imported.body)).not.toContain(secret);
    const before = (await api("GET", "/api/mcp/servers")).body;
    expect((await api("POST", "/api/mcp/servers/import", { json: JSON.stringify({ newone: command, notes: command }) })).status).toBe(409);
    expect((await api("POST", "/api/mcp/servers/import", { json: JSON.stringify({ newone: command, bad: { url: "ftp://invalid.example/mcp" } }) })).status).toBe(400);
    expect((await api("GET", "/api/mcp/servers")).body).toEqual(before);
    expect((await api("POST", "/api/mcp/servers/notes/test")).body).toMatchObject({ ok: true, tools: [{ name: "read_notes" }] });
    const { bot } = await control(["new-bot", "--name", "MCP fixture"]) as { bot: Bot };
    const selected = async (mcpServers: string[] | null) => {
      expect((await api("PATCH", `/api/bots/${bot.id}`, { mcpServers })).status).toBe(200);
    };
    const turn = async (expected: string[]) => {
      clearDump();
      await control(["send", "--bot", bot.id, "--text", "Reply briefly."]);
      const mounted = await dump();
      expect(Object.keys(mounted.mcpConfig.mcpServers).filter((name) => ["notes", "constructor"].includes(name))).toEqual(expected);
      expect((await control(["wait", "--bot", bot.id, "--timeout", "30"])).status).toBe("settled");
      return mounted;
    };
    await turn([]);
    for (const name of ["notes", "constructor"]) expect((await api("PATCH", `/api/mcp/servers/${name}`, { enabled: true })).status).toBe(200);
    await selected(["notes"]);
    const first = await turn(["notes"]);
    expect(first.systemPrompt).toContain('an MCP server for you: "notes"');
    await selected([]);
    const removed = await turn([]);
    expect(removed.pid).not.toBe(first.pid);
    expect(removed.systemPrompt).not.toContain("MCP server for you");
    await selected(null);
    expect((await turn(["notes", "constructor"])).pid).not.toBe(removed.pid);
  });
}, 90_000);

it("validates MCP grants, refuses live changes and client sessions, and rechecks delayed imports after revocation", async () => {
  await withFixture("hang", async ({ api, control, dump, url }) => {
    const { bot } = await control(["new-bot", "--name", "Working fixture"]) as { bot: Bot };
    const { bot: idle } = await control(["new-bot", "--name", "Idle fixture"]) as { bot: Bot };
    for (const mcpServers of ["notes", [""], ["bad.name"], ["agents"], [1], Array.from({ length: 21 }, (_, i) => `server-${i}`)]) {
      expect((await api("PATCH", `/api/bots/${bot.id}`, { mcpServers })).status).toBe(400);
    }
    expect((await api("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["notes", "notes"] })).body.bot.mcpServers).toEqual(["notes"]);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { title: "Unrelated edit" })).body.bot.mcpServers).toEqual(["notes"]);
    expect((await api("PATCH", `/api/bots/${idle.id}`, { mcpServers: [] })).status).toBe(200);
    const pair = async (scopes: string[]) => {
      const opened = await api("POST", "/api/auth/pairing", { scopes });
      return (await api("POST", "/api/auth/pair", { code: opened.body.code, label: "Fixture client" })).body;
    };
    const client = await pair(["client"]);
    const clientHeaders = { authorization: `Bearer ${client.token}` };
    expect((await api("PATCH", `/api/bots/${bot.id}`, { mcpServers: [] }, clientHeaders)).status).toBe(403);
    expect((await api("POST", "/api/mcp/servers/import", { json: "{}" }, clientHeaders)).status).toBe(403);
    await control(["send", "--bot", bot.id, "--text", "Stay active."]);
    await dump();
    expect((await api("PATCH", `/api/bots/${bot.id}`, { mcpServers: [] }, { origin: url })).status).toBe(409);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["notes"] }, { origin: url })).status).toBe(200);
    expect((await api("PATCH", `/api/bots/${idle.id}`, { mcpServers: null })).status).toBe(200);
    expect((await api("PATCH", `/api/bots/${idle.id}`, { mcpServers: ["notes"] }, { origin: url })).status).toBe(200);
    await control(["interrupt", "--bot", bot.id]);
    // Stopping a deliberately hung provider can report failed; the permission boundary needs the turn idle.
    expect((await control(["wait", "--bot", bot.id, "--timeout", "30"])).bot.busy).toBe(false);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { mcpServers: [] })).status).toBe(200);
    const admin = await pair(["client", "admin"]);
    const body = JSON.stringify({ json: JSON.stringify({ late: command }) });
    let finishBody!: () => void;
    const lateResponse = new Promise<number>((resolve, reject) => {
      const req = request(`${url}/api/mcp/servers/import`, {
        method: "POST", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), authorization: `Bearer ${admin.token}` },
      }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode!)); });
      req.on("error", reject);
      req.write(body.slice(0, 1));
      finishBody = () => req.end(body.slice(1));
    });
    try {
      // The import mutex proves the first request authenticated and entered its body reader before revocation.
      await expect.poll(async () => (await api("POST", "/api/mcp/servers/import", { json: "{}" })).status).toBe(409);
      expect((await api("DELETE", `/api/auth/sessions/${admin.session.id}`)).status).toBe(200);
    } finally {
      finishBody();
    }
    const lateStatus = await lateResponse;
    expect(lateStatus).toBe(401);
    expect((await api("GET", "/api/mcp/servers")).body.servers).toEqual([]);
  });
}, 60_000);
