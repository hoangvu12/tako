import type { SetupSource } from "./setup-import.ts";

/** An MCP server from the settings file of one of the person's own AI apps on this computer. */
export interface OwnMcpServerRow {
  name: string;
  source: SetupSource;
  /** Why no bot gets it now: it waits for a sign-in, its entry names a value this computer doesn't have, or it doesn't start. */
  problem?: "sign-in" | "value-missing" | "not-starting";
}
