import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { claudeCodePrefixedListsConverted, mcpListsToPin, pinMcpListsOnce } from "./mcp-lists-pinned.ts";
import type { OwnMcpServers } from "./own-mcp-servers.ts";

const servers = {
  notes: { command: "npx", args: ["-y", "notes-mcp"], env: {}, enabled: true },
  linear: { type: "http", url: "https://mcp.linear.app/mcp", headers: {}, enabled: false },
  blender: { command: "uvx", args: ["blender-mcp"], env: {}, enabled: true, bot: "painter" },
};

describe("each bot's MCP servers, written down once at the update", () => {
  it("keeps every server a bot gets today, and leaves a list it already has", () => {
    const bots = [{ id: "painter" }, { id: "coder" }, { id: "picky", mcpServers: ["notes"] }];
    expect(mcpListsToPin(bots, servers)).toEqual([
      { botId: "painter", mcpServers: ["notes", "linear", "blender"] },
      { botId: "coder", mcpServers: ["notes", "linear"] },
    ]);
  });

  it("writes them only the first time", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "dusk-mcp-pinned-"));
    const patched: string[] = [];
    for (let start = 0; start < 2; start++) pinMcpListsOnce(dataDir, () => mcpListsToPin([{ id: "coder" }], servers), (botId) => patched.push(botId));
    expect(patched).toEqual(["coder"]);
  });
});

it("a bot that had some of the person's Claude Code servers keeps those, and its others are off", () => {
  const spec = { command: "x-mcp", args: [], env: {} };
  const own: OwnMcpServers = {
    servers: { github: { source: "claudeCode", spec }, "my-sentry": { source: "claudeCode", spec }, files: { source: "cursor", spec } },
    entries: [
      { source: "claudeCode", theirName: "github", name: "github", runsSameServer: true },
      { source: "claudeCode", theirName: "My.Sentry", name: "my-sentry", runsSameServer: true },
      { source: "claudeCode", theirName: "notes", name: "notes", runsSameServer: true },
      { source: "cursor", theirName: "files", name: "files", runsSameServer: true },
    ],
  };
  const bots = [{ id: "coder", mcpServers: ["notes", "claude-code:My.Sentry"] }, { id: "picky", mcpServers: ["notes"] }, { id: "new" }];
  expect(claudeCodePrefixedListsConverted(bots, own)).toEqual([{ botId: "coder", mcpServers: ["notes"], mcpServersOff: ["github"] }]);
});
