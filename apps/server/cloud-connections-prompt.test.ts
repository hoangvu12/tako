import { describe, expect, it } from "vite-plus/test";

import { createConnectionPrompt, type ConnectionPromptSources } from "./cloud-connections-prompt.ts";
import type { McpAuthState } from "./mcp-oauth.ts";

const SERVERS = {
  dodo: { command: "npx", args: ["-y", "dodopayments-mcp"], env: {}, enabled: true },
  linear: { type: "http", url: "https://mcp.linear.app/sse", headers: {}, enabled: true },
  jira: { type: "http", url: "https://mcp.atlassian.com/v1/sse", headers: {}, oauth: { clientId: "c" }, enabled: true },
  notes: { type: "http", url: "http://127.0.0.1:9/mcp", headers: {}, enabled: true, runsOn: { environmentId: "env-1", label: "Milind's MacBook" } },
  off: { type: "http", url: "https://mcp.off.example/mcp", headers: {}, enabled: false },
};

function sources(auth: Record<string, McpAuthState> = {}, connected: Record<string, boolean> = {}): ConnectionPromptSources & { reads: string[][] } {
  const reads: string[][] = [];
  return {
    reads,
    mcpServers: () => SERVERS,
    mcpAuth: (name) => auth[name] ?? "none",
    composioConnected: async (slugs) => { reads.push(slugs); return Object.fromEntries(slugs.map((slug) => [slug, connected[slug] === true])); },
  };
}

describe("what a bot is told about connections that are not working right now", () => {
  it("names a signed-out server and an assigned app that is not connected, with no link", async () => {
    const source = sources({ linear: "needs-sign-in", jira: "signed-in" }, { gmail: false, slack: true });
    const prompt = createConnectionPrompt(source);
    const bot = { id: "kiwi", connectorTools: { gmail: { tools: "*" as const }, slack: { tools: "*" as const } } };
    const line = await prompt(bot);
    expect(line).toContain(" Signed out right now: the MCP server linear. When a task needs one, tell the person in one line to sign in to it in Takodachi's Apps; do not try its tools until then.");
    expect(line).toContain(" Assigned to this bot but not connected right now: Gmail. Do not offer or try their tools;");
    expect(line).not.toMatch(/My Cloud|Milind|connect=/);
  });

  it("only of the servers the bot uses, and a server with OAuth that was never signed in counts", async () => {
    const prompt = createConnectionPrompt(sources({ linear: "needs-sign-in", jira: "none", off: "needs-sign-in" }));
    expect(await prompt({ id: "kiwi" })).toContain("the MCP servers linear, jira.");
    expect(await prompt({ id: "kiwi", mcpServers: ["dodo", "notes", "off"] })).toBe("");
  });

  it("says nothing to a bot of another bot's own server", async () => {
    const servers = { linear: { ...SERVERS.linear, bot: "frost" } };
    const prompt = createConnectionPrompt({ ...sources({ linear: "needs-sign-in" }), mcpServers: () => servers });
    expect(await prompt({ id: "lead" })).toBe("");
    expect(await prompt({ id: "frost" })).toContain("the MCP server linear.");
  });

  it("reads connected apps as the turn starts, so the turn after a connect knows", async () => {
    const connected = { gmail: false, slack: true };
    const source = sources({}, connected);
    const prompt = createConnectionPrompt(source);
    const bot = { id: "kiwi", mcpServers: [], connectorTools: { gmail: { tools: "*" as const }, slack: { tools: "*" as const } } };
    expect(await prompt(bot)).toContain(" Assigned to this bot but not connected right now: Gmail.");
    connected.gmail = true;
    expect(await prompt(bot)).toBe("");
    expect(source.reads).toEqual([["gmail", "slack"], ["gmail"]]);
    expect(await prompt({ ...bot, composio: false })).not.toContain("Gmail");
  });

  it("a connected-apps read that failed is not tried again on every turn", async () => {
    let asked = 0;
    const prompt = createConnectionPrompt({ ...sources(), composioConnected: async () => { asked++; throw new Error("The connected-apps service is unavailable."); } });
    const bot = { id: "kiwi", mcpServers: [], connectorTools: { gmail: { tools: "*" as const } } };
    expect(await prompt(bot)).toBe("");
    expect(await prompt(bot)).toBe("");
    expect(asked).toBe(1);
  });
});
