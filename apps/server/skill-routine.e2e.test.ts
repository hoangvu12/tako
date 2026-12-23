import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { runControlDusk } from "../../scripts/control-dusk.ts";
import type { WireBot, WireMessage } from "../../packages/shared/wire.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";

const skill = (name: string, description: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n## Rules\n- When a line says promo, skip it: those prices expire the same day.\n`;
const PRICE_CHECK = skill("supplier-price-check", "Checks supplier prices and flags the rises.");
const EVERY_MONDAY = {
  action: "create", when: "schedule", name: "Supplier price check",
  instructions: "Check supplier prices and flag the rises for the bakery account. Use the supplier-price-check skill.",
  schedule: { type: "weekly", time: "08:00", weekdays: ["monday"] },
};

it("a skill the bot saves by itself and a routine for the same work live side by side, a routine run saves no skill, and Undo takes only the skill away", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "dusk-skill-routine-"));
  const tools = join(scratch, "tools.json");
  const server = await launchRestartableServer({ env: { FAKE_CLAUDE_MCP_TOOLS_FILE: tools } });
  const { url } = server;
  const api = async <T = any>(path: string, method = "GET", body?: unknown): Promise<T> => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json() as T;
    expect(response.ok, `${method} ${path}: ${JSON.stringify(result)}`).toBe(true);
    return result;
  };
  const callsNext = (...calls: Array<{ tool: string; arguments: unknown }>) => writeFileSync(tools, JSON.stringify(calls));
  try {
    const { bot } = await api<{ bot: WireBot }>("/api/bots", "POST", { name: "Buyer" });
    const skills = async () => (await api<{ skills: Array<{ name: string; enabled: boolean }> }>(`/api/bots/${bot.id}/skills`)).skills.map(({ name, enabled }) => ({ name, enabled }));
    const routines = async () => (await api<{ routines: Array<{ id: string; name: string; enabled: boolean }> }>("/api/routines")).routines.map(({ id, name, enabled }) => ({ id, name, enabled }));
    const cards = async () => (await api<{ messages: WireMessage[] }>(`/api/threads/${bot.threadId}/messages?limit=100`)).messages.flatMap((message) => message.card?.skillRequest ? [message.card] : []);

    callsNext({ tool: "trigger", arguments: EVERY_MONDAY }, { tool: "skill_manage", arguments: { action: "create", source: "conversation", skill_md: PRICE_CHECK } });
    await runControlDusk(["send", "--bot", bot.id, "--task", bot.threadId, "--text", "check my supplier prices, skip promo lines, and do it every monday at 8", "--url", url]);
    await runControlDusk(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30", "--url", url]);
    rmSync(tools);

    const saved = [{ name: "supplier-price-check", enabled: true }];
    const [routine] = await routines();
    expect(await skills()).toEqual(saved);
    expect(routine).toMatchObject({ name: "Supplier price check", enabled: true });
    const [card, ...others] = await cards();
    expect(others).toEqual([]);
    expect(card).toMatchObject({ autoApplied: true, answered: "allow", skillRequest: { name: "supplier-price-check", preview: PRICE_CHECK } });

    callsNext({ tool: "skill_manage", arguments: { action: "create", source: "conversation", skill_md: skill("invoice-export", "Exports the month's invoices.") } });
    const { run } = await api<{ run: { id: string } }>(`/api/routines/${routine!.id}/run`, "POST", {});
    await expect.poll(async () => (await api<{ runs: Array<{ id: string; status: string }> }>("/api/routines")).runs.find((one) => one.id === run.id)?.status, { timeout: 30_000 }).toBe("completed");
    rmSync(tools);
    expect(await skills()).toEqual(saved);

    await server.stop();
    await server.start();
    expect(await skills()).toEqual(saved);
    expect(await routines()).toEqual([routine]);

    await api(`/api/threads/${bot.threadId}/undo`, "POST", { requestId: card!.requestId });
    expect(await skills()).toEqual([]);
    expect(await routines()).toEqual([routine]);
  } finally {
    await server.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, 180_000);
