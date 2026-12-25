// Tako on a real server in an isolated fixture: a new install's first bot, never deleted or archived, taken off the
// sidebar by its switch, and still holding a Chief's tools once another bot is the Chief. The fake engine holds its turn
// open so this test can start the agents server that turn was handed and call create_bot the way the engine would.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";
import { childEnv } from "./testing/tako-env.ts";
import { agentsEnv, connectMcp, type McpMount } from "./testing/mounted-mcp.ts";

type Answer = { id: number; result?: { content?: Array<{ text: string }>; isError?: boolean }; error?: { code: number; message: string } };

async function callTool(server: McpMount, name: string, args: unknown): Promise<Answer> {
  const connection = connectMcp(server, childEnv({}));
  try {
    return await connection.request("tools/call", { name, arguments: args }) as Answer;
  } finally {
    await connection.close();
  }
}

it("makes Tako a new install's first bot, never deleted, hidden by its switch, with a Chief's tools after the Chief moves on", async () => {
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "hang" });
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${fixture.info.url}${path}`, { method, headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10_000) });
    return { status: response.status, body: await response.json() as any };
  };
  const control = (args: string[]) => runControlTako([...args, "--url", fixture.info.url]) as Promise<any>;
  const bots = async () => (await api("GET", "/api/bots")).body.bots as any[];
  try {
    const [milo] = await bots();
    // The fixture renames its starter; it is still the new install's Tako.
    expect(milo).toMatchObject({ color: "chrome", chiefOfStaff: true, defaultBot: {} });
    expect(milo.messages.map((message: any) => [message.kind, message.helperIntro])).toEqual([["options", true]]);

    const refused = await api("DELETE", `/api/bots/${milo.id}`);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe(`${milo.name} is your Chief of Staff. Make another bot the Chief of Staff first.`);
    expect((await api("PATCH", `/api/bots/${milo.id}`, { hidden: true })).status).toBe(400);
    expect((await api("PATCH", `/api/bots/${milo.id}`, { sidebarHidden: true })).status).toBe(200);
    expect((await bots()).find((bot) => bot.id === milo.id)?.sidebarHidden).toBe(true);
    expect((await api("PATCH", `/api/bots/${milo.id}`, { sidebarHidden: false })).status).toBe(200);
    expect((await bots()).find((bot) => bot.id === milo.id)?.sidebarHidden).toBe(false);

    const { bot: clive } = await control(["new-bot", "--name", "Clive"]);
    expect((await api("PATCH", `/api/bots/${clive.id}`, { sidebarHidden: true })).status).toBe(400);
    expect((await api("PATCH", `/api/bots/${clive.id}`, { chiefOfStaff: true })).status).toBe(200);
    expect((await bots()).find((bot) => bot.id === milo.id)?.chiefOfStaff).toBeFalsy();

    await control(["send", "--bot", milo.id, "--text", "Stay active."]);
    await expect.poll(() => existsSync(fixture.fixtureDumpPath), { timeout: 30_000 }).toBe(true);
    const launched = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as { systemPrompt: string; mcpConfig: { mcpServers: Record<string, McpMount> } };
    rmSync(fixture.fixtureDumpPath, { force: true });
    const agents = launched.mcpConfig.mcpServers.agents!;
    expect(agentsEnv(agents).TAKO_CHIEF_OF_STAFF).toBe("1");
    expect(launched.systemPrompt).toContain("You are also this person's helper");
    expect(launched.systemPrompt).toContain("but you are not the Chief");
    const created = await callTool(agents, "create_bot", { name: "Scout", role: "Researcher", instructions: "Find what the person asks for." });
    expect(created.error).toBeUndefined();
    expect(created.result?.isError, created.result?.content?.[0]?.text).toBeFalsy();
    const after = await bots();
    expect(after.find((bot) => bot.name === "Scout")?.chiefOfStaff).toBeFalsy();
    expect(after.filter((bot) => bot.chiefOfStaff).map((bot) => bot.id)).toEqual([clive.id]);
    expect(after.filter((bot) => bot.defaultBot).map((bot) => bot.id)).toEqual([milo.id]);
    await control(["interrupt", "--bot", milo.id]);
    await expect.poll(async () => (await api("DELETE", `/api/bots/${milo.id}`)).status, { timeout: 20_000 }).toBe(200);
    expect((await bots()).some((bot) => bot.id === milo.id || bot.defaultBot)).toBe(false);
  } finally {
    await fixture.close();
  }
}, 120_000);

it("lets Tako read the unread notifications and mark finished work read, and gives no other bot the tools", async () => {
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "hang" });
  const api = async (path: string) => (await (await fetch(`${fixture.info.url}${path}`, { signal: AbortSignal.timeout(10_000) })).json()) as any;
  const control = (args: string[]) => runControlTako([...args, "--url", fixture.info.url]) as Promise<any>;
  const launch = async (botId: string) => {
    await control(["send", "--bot", botId, "--text", "Stay active."]);
    await expect.poll(() => existsSync(fixture.fixtureDumpPath), { timeout: 30_000 }).toBe(true);
    const dump = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as { mcpConfig: { mcpServers: Record<string, McpMount> } };
    rmSync(fixture.fixtureDumpPath, { force: true });
    return dump.mcpConfig.mcpServers.agents!;
  };
  const text = (answer: Answer) => answer.result?.content?.[0]?.text ?? "";
  try {
    const [milo] = (await api("/api/bots")).bots as any[];
    const agents = await launch(milo.id);
    expect(agentsEnv(agents).TAKO_DEFAULT_BOT).toBe("1");

    const unread = await callTool(agents, "list_unread_notifications", {});
    expect(unread.result?.isError, text(unread)).toBeFalsy();
    expect(text(unread)).toContain('"notifications":[');
    const marked = await callTool(agents, "mark_notifications_read", { ids: ["no-such-notification"] });
    expect(marked.result?.isError, text(marked)).toBeFalsy();
    expect(text(marked)).toContain("Marked none read.");
    expect(text(marked)).toContain("no-such-notification: not an unread notification");
    expect((await callTool(agents, "mark_notifications_read", { ids: "all" })).result?.isError).toBe(true);

    await control(["interrupt", "--bot", milo.id]);
    await expect.poll(async () => ((await api("/api/bots")).bots as any[]).some((bot) => bot.busy), { timeout: 30_000 }).toBe(false);

    const { bot: clive } = await control(["new-bot", "--name", "Clive"]);
    const other = await launch(clive.id);
    expect(agentsEnv(other).TAKO_DEFAULT_BOT).toBe("0");
    expect((await callTool(other, "list_unread_notifications", {})).result?.isError ?? true).toBe(true);
    expect((await callTool(other, "mark_notifications_read", { ids: ["no-such-notification"] })).result?.isError ?? true).toBe(true);
    await control(["interrupt", "--bot", milo.id]);
    await control(["interrupt", "--bot", clive.id]);
  } finally {
    await fixture.close();
  }
}, 180_000);
