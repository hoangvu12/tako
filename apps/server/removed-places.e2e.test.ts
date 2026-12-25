import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";
import { availableTools, catalogProfileFromEnv } from "./drivers/agents-catalog.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { agentsEnv, type McpMount } from "./testing/mounted-mcp.ts";

type Bot = { id: string; threadId: string; computer?: string; tasks: Array<{ threadId: string; surface?: string }> };
type Line = { kind?: string; tool?: { name: string } };

const send = async (url: string, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() as any };
};

it("reads a bot saved on a place instead of a computer as free to use all, with one line in the chat where that place is gone", async () => {
  const server = await launchRestartableServer();
  try {
    const make = async (name: string) => (await send(server.url, "POST", "/api/bots", { name })).body.bot as Bot;
    const [desktop, browser, local] = [await make("Desk"), await make("Surfer"), await make("Homebody")];
    const savedPlace: Record<string, string> = { [desktop.id]: "vm", [browser.id]: "browser", [local.id]: "local" };
    expect((await send(server.url, "PATCH", `/api/bots/${local.id}/tasks/${local.threadId}`, { surface: "vm" })).status).toBe(200);

    await server.stop();
    const botsFile = join(server.dataDir, "bots.json");
    const saved = JSON.parse(readFileSync(botsFile, "utf8")) as Bot[];
    writeFileSync(botsFile, JSON.stringify(saved.map((bot) => ({ ...bot, computer: savedPlace[bot.id] ?? bot.computer }))));
    await server.start();

    const bots = (await send(server.url, "GET", "/api/bots?messages=0")).body.bots as Bot[];
    const after = (bot: Bot) => bots.find((one) => one.id === bot.id)!;
    expect(after(desktop)).not.toHaveProperty("computer");
    expect(after(browser)).not.toHaveProperty("computer");
    expect(after(local)).not.toHaveProperty("computer");
    expect(after(local).tasks.find((task) => task.threadId === local.threadId)).not.toHaveProperty("surface");
    const notes = async (bot: Bot) => ((await send(server.url, "GET", `/api/threads/${bot.threadId}/messages`)).body.messages as Line[])
      .filter((line) => line.kind === "activity" && line.tool?.name.startsWith("This bot worked ")).map((line) => line.tool!.name);
    expect(await notes(desktop)).toEqual(["This bot worked on the private desktop, which this version of Tako doesn't include, so it's now set to “All computers”."]);
    expect(await notes(browser)).toEqual(["This bot worked in the built-in browser, which this version of Tako doesn't include, so it's now set to “All computers”."]);
    expect(await notes(local)).toEqual([]);

    await server.stop();
    await server.start();
    expect(await notes(desktop), "said once, not at every start").toHaveLength(1);
  } finally {
    await server.close();
  }
}, 120_000);

it("mounts no browser for a bot's turn and offers it no Private desktop or browser to pick", async () => {
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "hang" });
  const dump = fixture.fixtureDumpPath;
  const url = fixture.info.url;
  try {
    expect((await send(url, "GET", "/api/config")).body.features.browser).toBe(false);
    const { bot } = await runControlTako(["new-bot", "--name", "Picker", "--url", url]) as { bot: Bot };
    await runControlTako(["send", "--bot", bot.id, "--text", "book me a table for two", "--url", url]);
    await expect.poll(() => existsSync(dump), { timeout: 30_000 }).toBe(true);
    const { mcpConfig, systemPrompt } = JSON.parse(readFileSync(dump, "utf8")) as { mcpConfig: { mcpServers: Record<string, McpMount> }; systemPrompt: string };
    expect(Object.keys(mcpConfig.mcpServers)).not.toContain("browser");
    expect(systemPrompt).not.toContain("agent_browser");
    const token = agentsEnv(mcpConfig.mcpServers.agents).TAKO_COMMS_TOKEN;
    const listed = await fetch(`${url}/api/internal/computer/select`, { headers: { authorization: `Bearer ${token}` } });
    expect(listed.status).toBe(200);
    const surfaces = ((await listed.json()) as { options: Array<{ surface: string }> }).options.map((option) => option.surface);
    expect(surfaces).toContain("cloud");
    expect(surfaces).not.toContain("vm");
    expect(surfaces).not.toContain("browser");
    const picker = availableTools(catalogProfileFromEnv(agentsEnv(mcpConfig.mcpServers.agents))).find((tool) => tool.name === "select_computer");
    expect(JSON.stringify(picker?.inputSchema)).not.toContain("browser");
  } finally {
    await fixture.close();
  }
}, 120_000);
