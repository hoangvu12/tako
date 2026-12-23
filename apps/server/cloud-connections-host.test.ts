import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { createCloudConnectionsHost } from "./cloud-connections-host.ts";
import type { AppConfig } from "./config.ts";
import { McpOAuthManager } from "./mcp-oauth.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await removeTempDir(dir); });
const temp = () => { const dir = mkdtempSync(join(tmpdir(), "dusk-connections-host-")); dirs.push(dir); return dir; };

const LINEAR = "https://mcp.linear.app/sse";

function host() {
  const dir = temp();
  const config = { mcpServers: { linear: { type: "http", url: LINEAR, headers: {}, enabled: true }, dodo: { command: "npx", args: ["dodo"], env: {}, enabled: true } } } as unknown as AppConfig;
  const mcpOAuth = new McpOAuthManager({ file: join(dir, "mcp-oauth.json") });
  const connections = createCloudConnectionsHost({ config: () => config, mcpOAuth, vaultSecrets: () => [], connectedApps: async () => [] });
  return { connections, mcpOAuth };
}

describe("what a bot is told of its connections", () => {
  it("tells a bot that a server it uses is signed out right now", async () => {
    const desktop = host();
    desktop.mcpOAuth.markNeedsSignIn("linear", LINEAR);
    expect(await desktop.connections.prompt({ id: "kiwi" })).toBe(" Signed out right now: the MCP server linear. When a task needs one, tell the person in one line to sign in to it in Takodachi's Apps; do not try its tools until then.");
  });
});
