import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import type { AppConfig } from "./config.ts";
import { settingsTurnFields } from "./turn-settings.ts";

const OFF = { claudeUserMcp: false, claudeUserSetup: false };
const MCP = { ...OFF, claudeUserMcp: true };

const dirs: string[] = [];
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), "dusk-turn-settings-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("turn fields from Settings", () => {
  it("points the turn at this Device's own ~/.claude only when the setup switch is on", () => {
    const home = temp();
    expect(settingsTurnFields({} as AppConfig, OFF, undefined, home)).not.toHaveProperty("claudeUserSetupDir");
    const on = settingsTurnFields({} as AppConfig, { ...OFF, claudeUserSetup: true }, undefined, home);
    expect(on.claudeUserSetupDir).toBe(join(home, ".claude"));
    expect(on).not.toHaveProperty("claudeCodeMcp");
  });

  it("gives a turn only the Claude Code servers switched on for its bot, with the MCP switch on and no organization's MCP limit", () => {
    const cfg = {} as AppConfig, home = temp();
    const github = { command: "npx", args: ["-y", "github-mcp"] }, sentry = { type: "http", url: "https://mcp.sentry.example/mcp" };
    writeFileSync(join(home, ".claude.json"), JSON.stringify({ projects: { "/work": { mcpServers: { local: { command: "x" } } } }, mcpServers: { github, sentry } }));
    expect(settingsTurnFields(cfg, MCP, ["notes", "claude-code:sentry"], home).claudeCodeMcp).toEqual({ sentry });
    expect(settingsTurnFields(cfg, MCP, undefined, home).claudeCodeMcp).toEqual({ github, sentry });
    expect(settingsTurnFields(cfg, MCP, ["notes"], home)).not.toHaveProperty("claudeCodeMcp");
    expect(settingsTurnFields(cfg, OFF, undefined, home)).not.toHaveProperty("claudeCodeMcp");
  });
});
