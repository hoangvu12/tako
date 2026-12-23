import { existsSync, readFileSync, rmSync } from "node:fs";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer } from "../../scripts/control-dusk.ts";
import { callTool, toolCallContextFromEnv } from "./drivers/agents-call.ts";
import { agentsEnv } from "./testing/mounted-mcp.ts";

it("keeps a skill a bot writes for that bot until another is given it, and one a turn was told about readable as it was after an update", async () => {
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
    for (const bot of [author, mate]) await api("PATCH", `/api/bots/${bot.id}`, { computer: "off", browser: false });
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
    const toldPath = (dump: any) => {
      const { content } = dump.prompt.message;
      const told = dump.systemPrompt + (typeof content === "string" ? content : content.map((part: { text?: string }) => part.text ?? "").join("\n"));
      return /invoice-review:[^\n]*Read "([^"]+SKILL\.md)"/.exec(told)?.[1];
    };
    const listed = async (bot: typeof author) => (await api("GET", `/api/bots/${bot.id}/skills`)).skills.find((row: { name: string }) => row.name === "invoice-review");

    const first = await start(author);
    const written = await callTool("skill_manage", { action: "create", source: "conversation", skill_md: skill("Version one.") }, first.context);
    expect(written.isError, written.text).not.toBe(true);
    await stop(author);
    expect(await listed(author)).toMatchObject({ enabled: true });
    expect(await listed(mate)).toMatchObject({ enabled: false });
    const without = await start(mate);
    expect(toldPath(without.dump)).toBeUndefined();
    await stop(mate);

    await api("PATCH", `/api/bots/${mate.id}/skills/invoice-review`, { enabled: true });
    const reader = await start(mate);
    const path = toldPath(reader.dump)!;
    expect(readFileSync(path, "utf8")).toContain("Version one.");
    const updated = await callTool("skill_manage", { action: "update", skill_name: "invoice-review", source: "conversation", skill_md: skill("Version two.") }, reader.context);
    expect(updated.isError, updated.text).not.toBe(true);
    expect(readFileSync(path, "utf8")).toContain("Version one.");
    await stop(mate);

    const next = await start(author);
    expect(readFileSync(toldPath(next.dump)!, "utf8")).toContain("Version two.");
    await stop(author);
  } finally {
    await fixture.close();
  }
}, 60_000);
