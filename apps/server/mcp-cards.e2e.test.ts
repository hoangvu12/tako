import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer } from "../../scripts/control-tako.ts";
import { agentsEnv } from "./testing/mounted-mcp.ts";
import { setMode } from "./testing/permission-mode.ts";

const FAKE_MCP = fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url));

async function onSupervised(run: (f: {
  api: (method: string, path: string, body?: unknown, expected?: number, token?: string) => Promise<any>;
  config: () => any; iris: { id: string; threadId: string }; card: () => Promise<any>; adding: () => Promise<{ shown: any; added: Promise<Response> }>;
}) => Promise<void>) {
  const scratch = mkdtempSync(join(tmpdir(), "tako-mcp-card-"));
  const gate = join(scratch, "finish");
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate });
  const api = async (method: string, path: string, body?: unknown, expected = 200, token?: string) => {
    const response = await fetch(fixture.info.url + path, {
      method, headers: { "content-type": "application/json", origin: fixture.info.url, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(result).slice(0, 400)}`).toBe(expected);
    return result;
  };
  const dump = () => { try { return JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")); } catch { return null; } };
  const config = () => JSON.parse(readFileSync(join(fixture.info.dataDir, "config.json"), "utf8"));
  try {
    const iris = (await api("POST", "/api/bots", { name: "Iris" }, 201)).bot;
    await setMode(fixture.info.url, "supervised");
    const card = async () => (await api("GET", `/api/threads/${iris.threadId}/messages`)).messages.find((message: any) => message.card?.requestId && message.kind === "options");
    const adding = async () => {
      await api("POST", `/api/bots/${iris.id}/messages`, { threadId: iris.threadId, text: "Add the notes server", sendId: "mcp-card-e2e-send-0001" }, 202);
      let first: any;
      await expect.poll(() => { first = dump(); return JSON.stringify(first?.prompt ?? "").includes("Add the notes server"); }, { timeout: 20_000 }).toBe(true);
      const token: string = agentsEnv(first.mcpConfig.mcpServers.agents).TAKO_COMMS_TOKEN;
      const added = fetch(`${fixture.info.url}/api/internal/mcp-servers`, {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: "add", name: "notes", command: process.execPath, args: ["--experimental-strip-types", "--no-warnings", FAKE_MCP] }),
      });
      let shown: any;
      await expect.poll(async () => { shown = await card(); return shown?.card.answered; }, { timeout: 20_000 }).toBeUndefined();
      await expect.poll(async () => { shown = await card(); return Boolean(shown); }, { timeout: 20_000 }).toBe(true);
      return { shown, added };
    };
    await run({ api, config, iris, card, adding });
  } finally {
    writeFileSync(gate, "");
    await fixture.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}

it("on Supervised a bot's new server waits for the person's yes, and is then on for that bot alone", () => onSupervised(async ({ api, config, iris, card, adding }) => {
  const { shown, added } = await adding();
  expect(shown.card).toMatchObject({ title: "Change which tools it may use", options: ["Allow once", "Deny"] });
  expect(shown.card.subtitle).toContain("name: notes");
  expect(config().mcpServers?.notes).toBeUndefined();

  await api("POST", `/api/threads/${iris.threadId}/respond`, { requestId: shown.card.requestId, behavior: "allow" });
  const answer = await added;
  expect([answer.status, (await answer.json() as { text: string }).text]).toEqual([201, expect.stringContaining("Added MCP server notes and turned it on. Test: it started and listed its tools: read_notes.")]);
  expect(config().mcpServers.notes).toMatchObject({ enabled: true, bot: iris.id });
  expect((await card()).card.answered).toBe("allow");
}), 90_000);

it("on Supervised a no leaves the server out", () => onSupervised(async ({ api, config, iris, card, adding }) => {
  const { shown, added } = await adding();
  await api("POST", `/api/threads/${iris.threadId}/respond`, { requestId: shown.card.requestId, behavior: "deny" });
  const answer = await added;
  expect([answer.status, (await answer.json() as { error: string }).error]).toEqual([403, expect.stringContaining("The person did not allow this, so nothing changed.")]);
  expect(config().mcpServers?.notes).toBeUndefined();
  expect((await card()).card.answered).toBe("deny");
}), 90_000);
