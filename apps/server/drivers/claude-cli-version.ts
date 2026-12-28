import { parseVersionTriple, versionAtLeast } from "./acp/version-probe.ts";

export type ClaudeCliVersion = readonly [number, number, number];

/** The first Claude CLI to accept each flag; an unknown flag is a hard argument error. Checked
 * against the published binaries: --strict-mcp-config 1.0.60, --setting-sources 1.0.122. */
export const CLAUDE_FLAG_FLOORS = {
  "--strict-mcp-config": [1, 0, 60],
  "--setting-sources": [1, 0, 122],
  "--system-prompt-snapshot": [2, 1, 267],
  // 2.1.248 takes --restricted; 2.1.257 honours blockReadsOutsideWorkingDirectories.
  "--restricted": [2, 1, 257],
  // Keep-warm pings only. Not bisected: both are in every 2.1 build checked.
  "--fork-session": [2, 1, 0],
  "--no-session-persistence": [2, 1, 0],
  // Background calls. Not bisected: the guest path passes it from 2.1.257.
  "--tools": [2, 1, 257],
  "--disable-slash-commands": [2, 0, 60],
} as const satisfies Record<string, ClaudeCliVersion>;


/** From here a live stream-json session takes a turn's effort and fast mode as the control request
 * `apply_flag_settings` {effortLevel, fastMode}; null brings back the CLI's default, not a launch --effort. Checked on
 * 2.1.288 and 2.1.314, fastMode on 2.1.288 and 2.1.354. */
export const CLAUDE_EFFORT_CONTROL_FLOOR: ClaudeCliVersion = [2, 1, 288];

/** `claude --version` prints "2.1.232 (Claude Code)". */
export function parseClaudeCliVersion(stdout: string | null | undefined): ClaudeCliVersion | null {
  return parseVersionTriple(stdout ?? "");
}

const CLAUDE_MCP_WAIT_FLOOR: ClaudeCliVersion = [2, 1, 274];

/** Claude Code's first turn waits MCP_CONNECT_TIMEOUT_MS (5 seconds by default) for `alwaysLoad` servers and, from 2.1.274,
 * CLAUDE_CODE_MCP_STARTUP_WAIT_MS for the others; ToolSearch waits for one that connects later. It connects three local
 * servers at a time by default. https://code.claude.com/docs/en/env-vars */
export function claudeMcpWait(version: ClaudeCliVersion | null): Record<string, string> {
  return version !== null && versionAtLeast(version, CLAUDE_MCP_WAIT_FLOOR)
    ? { MCP_SERVER_CONNECTION_BATCH_SIZE: "20", CLAUDE_CODE_MCP_STARTUP_WAIT_MS: "1000", MCP_CONNECT_TIMEOUT_MS: "30000" } : {};
}

export function claudeCliSupports(version: ClaudeCliVersion | null, flag: keyof typeof CLAUDE_FLAG_FLOORS): boolean {
  return version === null || versionAtLeast(version, CLAUDE_FLAG_FLOORS[flag]);
}

const CALL_FLAGS = ["--tools", "--strict-mcp-config", "--setting-sources"] as const;

export function refuseClaudeTooOldForCalls(version: ClaudeCliVersion | null): void {
  if (version !== null && CALL_FLAGS.every((flag) => claudeCliSupports(version, flag))) return;
  throw new Error("This Claude Code can't be kept to a call's own functions. Update Claude Code, or pick another AI for calls.");
}
