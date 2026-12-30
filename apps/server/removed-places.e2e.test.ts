import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";
import { availableTools, catalogProfileFromEnv } from "./drivers/agents-catalog.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { agentsEnv, type McpMount } from "./testing/mounted-mcp.ts";

type Bot = { id: string; threadId: string; tasks: Array<{ threadId: string; surface?: string }> };

const send = async (url: string, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() as any };
};

it("takes a chat off the built-in browser, which this version doesn't include, when the server starts, and puts none on it", async () => {
  const withBrowser: NodeJS.ProcessEnv = { TAKO_AGENT_BROWSER_PATH: process.execPath };
  const server = await launchRestartableServer({ env: withBrowser });
  try {
    const bot = (await send(server.url, "POST", "/api/bots", { name: "Homebody" })).body.bot as Bot;
    expect((await send(server.url, "PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "browser" })).status).toBe(200);
    await server.stop();
    delete withBrowser.TAKO_AGENT_BROWSER_PATH;
    await server.start();
    const after = ((await send(server.url, "GET", "/api/bots?messages=0")).body.bots as Bot[]).find((one) => one.id === bot.id)!;
    expect(after.tasks.find((task) => task.threadId === bot.threadId)).not.toHaveProperty("surface");
    expect(await send(server.url, "PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "browser" })).toEqual({ status: 409, body: { error: "There is no built-in browser here. Pick another place to work." } });
  } finally {
    await server.close();
  }
}, 120_000);

it("mounts no browser for a bot's turn and offers it no browser to pick", async () => {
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
    expect(surfaces).not.toContain("browser");
    const picker = availableTools(catalogProfileFromEnv(agentsEnv(mcpConfig.mcpServers.agents))).find((tool) => tool.name === "select_computer");
    expect(JSON.stringify(picker?.inputSchema)).not.toContain("browser");
  } finally {
    await fixture.close();
  }
}, 120_000);
