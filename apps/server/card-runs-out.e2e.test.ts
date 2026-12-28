import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";
import { ASK_ABOUT_BLOCKED_STEP_TOOL } from "./drivers/agents-blocked-step-tool.ts";
import { blockIn } from "./testing/blocked-step.ts";
import { connectMcp, type McpConnection } from "./testing/mounted-mcp.ts";
import { startIn } from "./testing/permission-mode.ts";

const mountSchema = z.object({ mcpConfig: z.object({ mcpServers: z.object({
  agents: z.object({ url: z.string(), headers: z.record(z.string(), z.string()) }),
}) }) });

const dumps = mkdtempSync(join(tmpdir(), "card-runs-out-"));
let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
let connection: McpConnection;
let bot: { id: string; threadId: string };

async function inTheApp<T>(path: string): Promise<T> {
  const response = await fetch(`${fixture.info.url}${path}`, { headers: { origin: fixture.info.url, "sec-fetch-site": "same-origin" } });
  return await response.json() as T;
}

beforeAll(async () => {
  fixture = await launchVerificationServer({ ...process.env, ...startIn("auto"), FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_DUMP_DIR: dumps, TAKO_OUTBOUND_HOLD_MS: "1500" });
  const made = await runControlTako(["new-bot", "--name", "Scout", "--url", fixture.info.url]) as { bot: { id: string } };
  bot = (await inTheApp<{ bots: Array<typeof bot> }>("/api/bots?messages=0")).bots.find(({ id }) => id === made.bot.id)!;
  await runControlTako(["send", "--bot", bot.id, "--text", "Order the kettle.", "--url", fixture.info.url]);
  await vi.waitFor(() => expect(existsSync(fixture.fixtureDumpPath)).toBe(true), { timeout: 15_000 });
  connection = connectMcp(mountSchema.parse(JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8"))).mcpConfig.mcpServers.agents);
}, 60_000);

afterAll(async () => {
  await connection?.close();
  await fixture?.close();
  rmSync(dumps, { recursive: true, force: true });
});

it("closes a purchase nobody answered in time as run out, so the chat keeps saying it was not bought", async () => {
  const call = async (name: string, args: object) => (await connection.request("tools/call", { name, arguments: args })).result!.content![0]!.text!;
  const buy = () => call("confirm_purchase", { summary: { merchant: "Acme Kitchen", items: [{ name: "Kettle", quantity: 1 }], total: "$40.00" } });
  const purchase = async () => (await inTheApp<{ messages: Array<{ card?: { purchase?: unknown } }> }>(`/api/threads/${bot.threadId}/messages?limit=200`)).messages.find(({ card }) => card?.purchase)?.card;
  const blocked = await buy();
  expect(blocked).not.toContain("confirmed");
  expect(await purchase(), "no card before the bot asks").toBeUndefined();
  await call(ASK_ABOUT_BLOCKED_STEP_TOOL, { block: blockIn(blocked) });
  const buying = buy();
  await expect.poll(purchase, { timeout: 20_000, interval: 250 }).toMatchObject({ answered: "unavailable", dismissed: true, expired: true });
  expect(await buying).not.toContain("The person confirmed");
}, 60_000);
