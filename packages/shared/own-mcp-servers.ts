import type { SetupSource } from "./setup-import.ts";

/** An MCP server from the settings file of one of the person's own AI apps on this computer. */
export interface OwnMcpServerRow {
  name: string;
  source: SetupSource;
  /** The kinds of AI that start it for every bot by themselves: a bot on one of them always has it. */
  startedBy?: string[];
  signedIn?: true;
  /** Why no bot gets it now: it waits for a sign-in, its entry names a value this computer doesn't have, or it doesn't start. */
  problem?: "sign-in" | "value-missing" | "not-starting";
}

/** The kinds of AI that also read MCP servers from a settings file of their own, whatever a turn gives them. */
export const ENGINES_WITH_OWN_MCP_FILE: ReadonlySet<string> = new Set([
  "codex", "cursorAgent", "geminiAgent", "grokAgent", "piAgent", "antigravityAgent", "qwenAgent", "kimiAgent", "droidAgent",
  "opencodeGo", "hermesAgent", "copilotAgent", "deepseekAgent", "museCode", "customAcp",
]);

export function ownServerForBot(row: OwnMcpServerRow, bot: { mcpServersOff?: readonly string[] | null }, engineKind: string): { on: boolean; startedByItsEngine: boolean } {
  const startedByItsEngine = row.startedBy?.includes(engineKind) === true;
  return { startedByItsEngine, on: startedByItsEngine || !bot.mcpServersOff?.includes(row.name) };
}
