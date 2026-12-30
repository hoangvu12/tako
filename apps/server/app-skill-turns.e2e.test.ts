import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer } from "../../scripts/control-tako.ts";
import { callTool, toolCallContextFromEnv } from "./drivers/agents-call.ts";
import { agentsEnv } from "./testing/mounted-mcp.ts";

it("keeps a skill a bot writes for that bot, and one a turn was told about readable as it was after an update", async () => {
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "hang" });
  const { url } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json() as any;
    expect(response.status, JSON.stringify(result)).toBeLessThan(300);
    return result;
  };
  const skill = (version: string) => `---\nname: invoice-review\ndescription: Reviews invoices before payment.\n---\n\nRead every invoice line. ${version}\n`;
  try {
    const author = (await api("POST", "/api/bots", { name: "Skill author", section: "Finance fixture" })).bot;
    const mate = (await api("POST", "/api/bots", { name: "Skill reader", section: "Finance fixture" })).bot;
    for (const bot of [author, mate]) await api("PATCH", `/api/bots/${bot.id}`, { browser: false });
    const start = async (bot: typeof author) => {
      rmSync(fixture.fixtureDumpPath, { force: true });
      await api("POST", `/api/bots/${bot.id}/messages`, { text: "Review the invoice and save how as a skill." });
      await expect.poll(() => existsSync(fixture.fixtureDumpPath), { timeout: 15_000 }).toBe(true);
      const dump = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8"));
      return { dump, context: toolCallContextFromEnv(agentsEnv(dump.mcpConfig.mcpServers.agents)) };
    };
    const stop = async (bot: typeof author) => {
      await api("POST", `/api/bots/${bot.id}/interrupt`, {});
      await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).bots.find((row: typeof author) => row.id === bot.id)?.busy).toBe(false);
    };
    const linkedPath = (dump: { cwd: string }) => {
      const link = join(dump.cwd, ".claude", "skills", "invoice-review", "SKILL.md");
      return existsSync(link) ? realpathSync(link) : undefined;
    };
    const listed = async (bot: typeof author) => (await api("GET", `/api/bots/${bot.id}/skills`)).skills.find((row: { name: string }) => row.name === "invoice-review");

    const first = await start(author);
    const written = await callTool("skill_manage", { action: "create", source: "conversation", skill_md: skill("Version one.") }, first.context);
    expect(written.isError, written.text).not.toBe(true);
    await stop(author);
    expect(await listed(author)).toMatchObject({ enabled: true });
    expect(await listed(mate)).toBeUndefined();
    const without = await start(mate);
    expect(linkedPath(without.dump)).toBeUndefined();
    await stop(mate);

    const reader = await start(author);
    const path = linkedPath(reader.dump)!;
    expect(readFileSync(path, "utf8")).toContain("Version one.");
    const updated = await callTool("skill_manage", { action: "update", skill_name: "invoice-review", source: "conversation", skill_md: skill("Version two.") }, reader.context);
    expect(updated.isError, updated.text).not.toBe(true);
    expect(readFileSync(path, "utf8")).toContain("Version one.");
    await stop(author);

    const next = await start(author);
    expect(readFileSync(linkedPath(next.dump)!, "utf8")).toContain("Version two.");
    await stop(author);
  } finally {
    await fixture.close();
  }
}, 60_000);

it.skipIf(process.platform === "win32")("saves a skill again after a save that broke off", async () => {
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "hang" });
  try {
    const api = async (method: string, path: string, body?: unknown) => (await fetch(fixture.info.url + path, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json() as any;
    const { bot } = await api("POST", "/api/bots", { name: "Skill author" });
    await api("POST", `/api/bots/${bot.id}/messages`, { text: "Save how as a skill." });
    await expect.poll(() => existsSync(fixture.fixtureDumpPath), { timeout: 15_000 }).toBe(true);
    const context = toolCallContextFromEnv(agentsEnv(JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).mcpConfig.mcpServers.agents));
    const save = () => callTool("skill_manage", { action: "create", source: "conversation", skill_md: "---\nname: invoice-review\ndescription: Reviews invoices before payment.\n---\n\nRead every line.\n" }, context);
    const files = join(fixture.info.dataDir, "app-skills", "files");
    mkdirSync(files, { recursive: true });
    chmodSync(files, 0o500);
    await expect(save()).rejects.toThrow();
    chmodSync(files, 0o700);
    expect((await save()).text).toContain("invoice-review");
  } finally {
    await fixture.close();
  }
}, 60_000);
