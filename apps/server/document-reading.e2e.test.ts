import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer } from "../../scripts/control-tako.ts";
import { agentsEnv, connectMcp } from "./testing/mounted-mcp.ts";
import { pdfFixture } from "./testing/pdf-fixture.ts";

it("a bot with no key anywhere reads a PDF of its own conversation with read_file, and no other conversation's", async () => {
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "hang" });
  const base = fixture.info.url;
  const api = async (method: string, path: string, body: unknown, token?: string) => {
    const response = await fetch(base + path, { method, body: JSON.stringify(body),
      headers: { origin: base, "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) } });
    return { status: response.status, body: await response.json() as any };
  };
  const bytes = pdfFixture(["Invoice for café München €1080", "Second page: INV-2291"]);
  const upload = async (name: string): Promise<string> => {
    const response = await fetch(`${base}/api/files?name=${name}`, { method: "POST", headers: { origin: base, "content-type": "application/pdf" }, body: bytes });
    expect(response.status).toBe(201);
    return (await response.json() as { path: string }).path;
  };
  const give = async (botName: string, path: string) => {
    const { bot } = (await api("POST", "/api/bots", { name: botName })).body;
    await api("PATCH", `/api/bots/${bot.id}`, { computer: "off", browser: false });
    expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: `Read this.\n\n<attached-file path="${path}" name="invoice.pdf" />` })).status).toBe(202);
    return bot as { id: string };
  };
  try {
    const dump = join(fixture.info.dataDir, "fake-claude-dump.json");
    const file = await upload("invoice.pdf");
    const bot = await give("PDF reader", file);
    await expect.poll(() => existsSync(dump), { timeout: 15_000 }).toBe(true);
    const mount = JSON.parse(readFileSync(dump, "utf8")).mcpConfig.mcpServers.agents;
    const connection = connectMcp(mount, { PATH: process.env.PATH, HOME: fixture.info.dataDir });
    try {
      await connection.request("initialize", { protocolVersion: "2024-11-05" });
      const read = async (path: string) => (await connection.request("tools/call", { name: "read_file", arguments: { path } })).result!;
      const own = await read(file);
      expect(own.isError, JSON.stringify(own)).toBeFalsy();
      expect(own.content![0]!.text).toMatch(/\[page 1\][^]*café München €1080[^]*\[page 2\][^]*INV-2291/);

      const foreign = await upload("foreign.pdf");
      await give("Other conversation", foreign);
      expect((await read(foreign)).isError).toBe(true);
      expect((await read(join(fixture.info.dataDir, "config.json"))).isError).toBe(true);
    } finally {
      await connection.close();
    }
    await api("POST", `/api/bots/${bot.id}/interrupt`, {});
    expect((await api("POST", "/api/internal/document-text", { path: file }, agentsEnv(mount).TAKO_COMMS_TOKEN)).status).toBe(401);
  } finally {
    await fixture.close();
  }
}, 90_000);
