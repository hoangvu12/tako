import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnCli } from "../procs.ts";

type BackgroundFlag = "--tools" | "--no-session-persistence" | "--strict-mcp-config" | "--setting-sources" | "--disable-slash-commands";

export const BACKGROUND_CALL_TIMEOUT_MS = 60_000;

/** Claude CLI 2.1.303: only alwaysThinkingEnabled keeps Haiku 5.5 from thinking; MAX_THINKING_TOKENS=0 still left it
 * thinking on about half the calls, and any --effort turns thinking back on. */
function backgroundSettings(model: string): string {
  return JSON.stringify(/haiku/i.test(model) ? { alwaysThinkingEnabled: false, disableAllHooks: true } : { disableAllHooks: true });
}

export function backgroundCallArgs(input: {
  model: string;
  outputFormat: "json" | "text";
  supports: (flag: BackgroundFlag) => boolean;
  isolated: boolean;
  toolFree?: true;
  instructions?: string;
}): string[] | null {
  const args = ["-p", "--model", input.model, "--output-format", input.outputFormat, "--settings", backgroundSettings(input.model)];
  if (input.toolFree) {
    if (!input.supports("--tools") || !input.supports("--strict-mcp-config")) return null;
    args.push("--tools", "", "--strict-mcp-config");
  } else if (input.supports("--tools")) args.push("--tools", "");
  if (input.supports("--no-session-persistence")) args.push("--no-session-persistence");
  if (input.supports("--disable-slash-commands")) args.push("--disable-slash-commands");
  if (input.instructions !== undefined) args.push("--system-prompt", input.instructions, ...(/haiku/i.test(input.model) ? [] : ["--effort", "low"]));
  if (input.isolated) {
    if (!input.toolFree && input.supports("--strict-mcp-config")) args.push("--strict-mcp-config");
    if (input.supports("--setting-sources")) args.push("--setting-sources", "project");
  }
  return args;
}

/** Runs in an empty temp folder so no project settings or files leak in. */
export function spawnBackgroundCall(cli: string, args: string[], env: NodeJS.ProcessEnv) {
  const cwd = mkdtempSync(join(tmpdir(), "tako-claude-background-"));
  const removeCwd = () => {
    try { rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
  };
  try {
    return { child: spawnCli(cli, args, { cwd, stdio: ["pipe", "pipe", "pipe"], env, botWork: true }), removeCwd };
  } catch (error) {
    removeCwd();
    throw error;
  }
}
