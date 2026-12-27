import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { agentsEnv, connectMcp, type McpConnection } from "./testing/mounted-mcp.ts";
import { setMode } from "./testing/permission-mode.ts";

it("a bot's background_job call starts a job that outlives its turn, and the job's notify wakes the bot in a run", async () => {
  const folder = mkdtempSync(join(tmpdir(), "tako-jobs-e2e-"));
  const gate = join(folder, "finish");
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate });
  const api = async (method: string, path: string, body?: unknown, expected = 200, token?: string) => {
    const response = await fetch(fixture.info.url + path, {
      method, headers: { "content-type": "application/json", origin: fixture.info.url, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json() as any;
    expect(response.status, JSON.stringify(result)).toBe(expected);
    return result;
  };
  const dump = () => { try { return JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")); } catch { return {}; } };
  const turnPrompt = (): string => {
    const content = dump().prompt?.message?.content;
    return Array.isArray(content) ? content.map((block: { text?: string }) => block.text ?? "").join("\n") : String(content ?? "");
  };
  try {
    const bot = (await api("POST", "/api/bots", { name: "Scout" }, 201)).bot;
    const transcript = async (): Promise<any[]> => (await api("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    const busy = async () => (await api("GET", "/api/bots?messages=0")).bots.find((candidate: any) => candidate.id === bot.id).busy;
    await runControlTako(["send", "--bot", bot.id, "--task", bot.threadId, "--text", "Watch my brand deals group and tell me when a deal moves forward", "--url", fixture.info.url]);
    let token = "";
    await expect.poll(() => { token = agentsEnv(dump().mcpConfig?.mcpServers?.agents)?.TAKO_COMMS_TOKEN ?? ""; return Boolean(token); }, { timeout: 15_000 }).toBe(true);

    const beats = join(folder, "beats.txt");
    const command = `tako-notify --tell "watching the deals group" && sleep 3 && tako-notify "Acme moved to contract" && while true; do echo beat >> ${beats}; sleep 1; done`;
    const started = await api("POST", "/api/internal/jobs", { action: "start", label: "Deal watch", command, on_notify: "Tell the person only when a deal moves forward." }, 201, token);
    expect(started.text).toContain("keeps running after this turn");

    writeFileSync(gate, "finish");
    await expect.poll(busy, { timeout: 15_000 }).toBe(false);
    await expect.poll(async () => (await transcript()).some((m) => m.role === "bot" && m.text === "watching the deals group"), { timeout: 15_000 }).toBe(true);
    await expect.poll(turnPrompt, { timeout: 40_000 }).toContain("Acme moved to contract");
    expect(turnPrompt()).toContain("Tell the person only when a deal moves forward.");
    const lines = () => { try { return readFileSync(beats, "utf8").split("\n").length; } catch { return 0; } };
    await expect.poll(lines, { timeout: 10_000 }).toBeGreaterThan(2);
    await fixture.close();
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const stopped = lines();
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    expect(lines()).toBe(stopped);
  } finally {
    await fixture.close().catch(() => {});
    await removeTempDir(folder);
  }
}, 120_000);

it("at Ask before every action the start shows one card, and Allow starts the job", async () => {
  const folder = mkdtempSync(join(tmpdir(), "tako-jobs-e2e-ask-"));
  const gate = join(folder, "finish");
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate });
  let connection: McpConnection | undefined;
  const api = async (method: string, path: string, body?: unknown, expected = 200, token?: string) => {
    const response = await fetch(fixture.info.url + path, {
      method, headers: { "content-type": "application/json", origin: fixture.info.url, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json() as any;
    expect(response.status, JSON.stringify(result)).toBe(expected);
    return result;
  };
  const dump = () => { try { return JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")); } catch { return {}; } };
  try {
    const bot = (await api("POST", "/api/bots", { name: "Scout" }, 201)).bot;
    await setMode(fixture.info.url, "supervised");
    const transcript = async (): Promise<any[]> => (await api("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    await runControlTako(["send", "--bot", bot.id, "--task", bot.threadId, "--text", "Watch the deals group for me", "--url", fixture.info.url]);
    let token = "";
    await expect.poll(() => { token = agentsEnv(dump().mcpConfig?.mcpServers?.agents)?.TAKO_COMMS_TOKEN ?? ""; return Boolean(token); }, { timeout: 15_000 }).toBe(true);
    const beats = join(folder, "beats.txt");
    connection = connectMcp(dump().mcpConfig.mcpServers.agents);
    const starting = connection.request("tools/call", { name: "background_job", arguments: { action: "start", label: "Deal watch", command: `while true; do echo beat >> ${beats}; sleep 1; done` } });
    const openCard = async () => (await transcript()).find((m) => m.card && !m.card.answered)?.card;
    await expect.poll(openCard, { timeout: 15_000 }).toBeDefined();
    const card = await openCard();
    expect(card.subtitle).toContain("Deal watch");
    expect(existsSync(beats)).toBe(false);
    await api("POST", `/api/threads/${bot.threadId}/respond`, { requestId: card.requestId, behavior: "allow" });
    expect((await starting).result!.content![0]!.text).toContain("keeps running after this turn");
    writeFileSync(gate, "finish");
    const lines = () => { try { return readFileSync(beats, "utf8").split("\n").length; } catch { return 0; } };
    await expect.poll(lines, { timeout: 10_000 }).toBeGreaterThan(2);
  } finally {
    await connection?.close();
    await fixture.close();
    await removeTempDir(folder);
  }
}, 120_000);
