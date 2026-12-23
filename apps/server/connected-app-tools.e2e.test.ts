import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer } from "../../scripts/control-dusk.ts";
import { recordsBody } from "./records-block.ts";
import { startFakeApps } from "./testing/fake-apps.ts";
import { connectMcp, type McpMount } from "./testing/mounted-mcp.ts";

/** Starts a mounted connected-apps bridge the way the engine would and asks it for its tools and one call. */
async function ask(bridge: McpMount, call: { name: string; arguments: Record<string, unknown> }) {
  const connection = connectMcp(bridge);
  try {
    await connection.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "engine", version: "1" } });
    const listed = await connection.request("tools/list");
    return { names: (listed.result!.tools as { name: string }[]).map((tool) => tool.name), text: (await connection.request("tools/call", call)).result!.content![0]!.text! };
  } finally {
    await connection.close();
  }
}

const acpBridge = (entry: { command: string; args: string[]; env: Array<{ name: string; value: string }> }): McpMount =>
  ({ command: entry.command, args: entry.args, env: Object.fromEntries(entry.env.map(({ name, value }) => [name, value])) });

it("a bot given Gmail by its app switch reaches gmail.search_emails by name on Claude and on an ACP engine alike", async () => {
  const apps = await startFakeApps();
  apps.answer = () => [{ id: "m-ada", threadId: "t-ada", subject: "Q3 numbers", from: "Ada <ada@example.test>", body: "Here they are" }];
  const scratch = mkdtempSync(join(tmpdir(), "dusk-app-tools-"));
  const gate = join(scratch, "finish");
  const fixture = await launchVerificationServer({
    ...process.env, DUSK_APP_CATALOG_DIR: apps.catalogDir,
    FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_ACP_HANG_ON: "Find Ada's mail again",
  }, undefined, undefined, undefined, undefined, ["cline"]);
  const api = async (method: string, path: string, body?: unknown, expected = 200) => {
    const response = await fetch(fixture.info.url + path, {
      method, headers: { "content-type": "application/json", origin: fixture.info.url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(result).slice(0, 400)}`).toBe(expected);
    return result;
  };
  try {
    await Promise.all(["gmail", "googlecalendar"].map((app) => api("POST", `/api/connectors/apps/${app}/key`, { values: apps.key }, 201)));
    const bot = (await api("POST", "/api/bots", { name: "Paul" }, 201)).bot;
    // The record an Apps switch left before it also wrote the tool list: Gmail on by scope, no tool granted.
    await api("PATCH", `/api/bots/${bot.id}`, { composio: true, connectorTools: {}, connectorScopes: { apps: { gmail: "read", googlecalendar: "read" } } });
    const saved = JSON.parse(readFileSync(join(fixture.info.dataDir, "bots.json"), "utf8")).find((row: any) => row.id === bot.id);
    expect(saved.connectorTools).toEqual({ gmail: { tools: "*" }, googlecalendar: { tools: "*" } });

    const send = async (text: string, sendId: string) => api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text, sendId }, 202);
    await send("Find Ada's mail", "app-tools-e2e-send-0001");
    let claudeDump: any;
    await expect.poll(() => {
      try { claudeDump = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")); } catch { return false; }
      return Boolean(claudeDump.mcpConfig?.mcpServers?.apps);
    }, { timeout: 20_000 }).toBe(true);
    const onClaude = await ask(claudeDump.mcpConfig.mcpServers.apps, { name: "gmail.search_emails", arguments: { from: "ada@example.test" } });
    expect(onClaude.names).toEqual(expect.arrayContaining(["gmail.search_emails", "gmail.read_email", "gmail.read_email_thread", "googlecalendar.list_events"]));
    expect(onClaude.names, "a read-only app offers no tool that writes").not.toContain("gmail.send_email");
    expect(JSON.parse(recordsBody(onClaude.text))[0]).toMatchObject({ id: "m-ada", subject: "Q3 numbers" });
    expect(apps.calls.at(-1)).toMatchObject({ app: "gmail", action: "gmail_search_email", input: { from: "ada@example.test" } });
    writeFileSync(gate, "");
    await expect.poll(async () => (await api("GET", `/api/threads/${bot.threadId}/messages`)).messages
      .some((message: any) => message.role === "bot" && String(message.text).startsWith("reply to:")), { timeout: 20_000 }).toBe(true);

    // the reply can show before the turn has settled; a message sent then is steered into the Claude turn, never reaching Cline
    await expect.poll(async () => (await api("GET", "/api/bots")).bots.find((row: any) => row.id === bot.id)?.busy, { timeout: 20_000 }).toBe(false);
    await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "cline", model: "cline-default" } });
    const again = await send("Find Ada's mail again", "app-tools-e2e-send-0002");
    expect(again.steered, "the second ask starts its own Cline turn").toBeUndefined();
    const mounts = `${join(fixture.info.dataDir, "cline-launch.json")}.mcp.json`;
    // the launch file can be read before the turn's own mounts are in it
    let mounted: any;
    await expect.poll(() => {
      try { mounted = (JSON.parse(readFileSync(mounts, "utf8")) as any[]).find((entry) => entry.name === "apps"); } catch { return false; }
      return Boolean(mounted);
    }, { timeout: 20_000 }).toBe(true).catch(async (error: Error) => {
      const read = (path: string) => { try { return readFileSync(path, "utf8").slice(-2_000); } catch { return "(none)"; } };
      const state = await api("GET", "/api/bots");
      const row = state.bots.find((candidate: any) => candidate.id === bot.id);
      throw new Error(`${error.message}\nbusy: ${row?.busy}, queued: ${JSON.stringify(state.queued?.[bot.threadId] ?? [])}\nmessages: ${JSON.stringify(row?.messages?.slice(-8).map((m: any) => [m.role, m.kind, String(m.text ?? m.tool?.name ?? "").slice(0, 160)]))}\nmounts: ${read(mounts)}\nserver log: ${read(fixture.info.logPath)}`);
    });
    const onAcp = await ask(acpBridge(mounted), { name: "gmail_search_emails", arguments: { from: "ada@example.test" } });
    const plain = (names: string[]) => names.filter((name) => /^(gmail|googlecalendar)[._]/.test(name)).map((name) => name.replace(".", "_")).sort();
    expect(plain(onAcp.names), "the same tools under the same names").toEqual(plain(onClaude.names));
    expect(onAcp.names).toContain("gmail_search_emails");
    expect(JSON.parse(recordsBody(onAcp.text))[0]).toMatchObject({ id: "m-ada" });
  } finally {
    await fixture.close();
    await apps.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, 120_000);
