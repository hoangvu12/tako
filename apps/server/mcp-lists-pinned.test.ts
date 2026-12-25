import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { claudeCodeListsConverted, mcpListsToPin, pinMcpListsOnce, retireClaudeCodeSwitch } from "./mcp-lists-pinned.ts";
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
    const dataDir = mkdtempSync(join(tmpdir(), "tako-mcp-pinned-"));
    const patched: string[] = [];
    for (let start = 0; start < 2; start++) pinMcpListsOnce(dataDir, () => mcpListsToPin([{ id: "coder" }], servers), (botId) => patched.push(botId));
    expect(patched).toEqual(["coder"]);
  });
});

describe("the person's Claude Code servers at the update", () => {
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
  const bots = [{ id: "coder", mcpServers: ["notes", "claude-code:My.Sentry"] }, { id: "picky", mcpServers: ["notes"] }, { id: "none", mcpServers: [] }, { id: "new" }];

  it("a bot that had some of them keeps those, and its others are off", () => {
    expect(claudeCodeListsConverted(bots, own, () => false)).toEqual([{ botId: "coder", mcpServers: ["notes"], mcpServersOff: ["github"] }]);
  });

  it("a bot whose list had none of them while it could have them gets none, and one without a list gets them all", () => {
    expect(claudeCodeListsConverted(bots, own, (bot) => bot.id !== "picky")).toEqual([
      { botId: "coder", mcpServers: ["notes"], mcpServersOff: ["github"] },
      { botId: "none", mcpServers: [], mcpServersOff: ["github", "my-sentry"] },
    ]);
  });

  it.each([
    ["on", { claudeUserMcp: true, claudeUserSkills: false }, [true, false], { claudeUserSkills: false }],
    ["off", { claudeUserMcp: false, claudeUserSkills: true }, [false, false], { claudeUserSkills: true }],
  ])("the old switch, left %s, counts at one start only, and the file keeps its other settings", (_state, saved, seen, left) => {
    const dataDir = mkdtempSync(join(tmpdir(), "tako-old-switch-"));
    const file = join(dataDir, "app-settings.json");
    writeFileSync(file, JSON.stringify(saved));
    const starts: boolean[] = [];
    for (let start = 0; start < 2; start++) retireClaudeCodeSwitch(dataDir, (wasOn) => starts.push(wasOn));
    expect(starts).toEqual(seen);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(left);
  });
});
