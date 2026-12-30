/** Names Tako gives its own MCP servers; a custom server may not take one. */
export const RESERVED_MCP_NAMES: ReadonlySet<string> = new Set([
  "tako",
  "computer",
  "agents",
  "apps",
  "composio",
  "own_apps",
  "browser",
  "email",
  "dweb",
  "tako_apps",
  "tako_browser",
  "tako_computer",
]);

/** A server name from any text: lowercase letters, numbers, `_` and `-`, starting with a letter, at most 32. */
export function slugMcpName(raw: string): string {
  const slug = raw.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
  return /^[a-z]/.test(slug) ? slug : slug ? `mcp-${slug}`.slice(0, 32) : "";
}

/** What Tako names a server another tool calls `raw`; a name Tako keeps for itself gets an mcp- prefix. */
export function importedMcpServerName(raw: string): string {
  const slug = slugMcpName(raw);
  return RESERVED_MCP_NAMES.has(slug) ? `mcp-${slug}`.slice(0, 32) : slug;
}

export type OwnServer = "agents" | "apps" | "browser" | "computer" | "email";
export type OwnTool = `mcp__${OwnServer}__${string}`;
