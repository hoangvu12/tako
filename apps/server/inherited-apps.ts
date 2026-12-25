import type { ConnectorScopes } from "../../packages/shared/connector-scopes.ts";
import type { ConnectorToolGrant } from "../../packages/shared/wire.ts";

/** What a bot may use of the connected apps: the switch, each app's tools and read or write level, its MCP servers. */
export interface AppGrants {
  composio?: boolean;
  connectorTools?: Record<string, ConnectorToolGrant>;
  connectorScopes?: ConnectorScopes;
  mcpServers?: string[];
  mcpServersOff?: string[];
}

const GRANTS = ["composio", "connectorTools", "connectorScopes", "mcpServers", "mcpServersOff"] as const;

/** The connected apps a bot a Chief creates starts with: a copy of the Chief's own grants and levels, never more. */
export function appsFromCreator(creator: AppGrants, created: Pick<AppGrants, "mcpServers">): AppGrants {
  const grants: AppGrants = {};
  for (const key of GRANTS) if (creator[key] !== undefined) Object.assign(grants, { [key]: structuredClone(creator[key]) });
  const picked = created.mcpServers ?? [];
  grants.mcpServers = creator.mcpServers ? picked.filter((name) => creator.mcpServers!.includes(name)) : [...picked];
  // Absent would mean every tool once connected apps are turned on.
  if (grants.composio === false) grants.connectorTools ??= {};
  return grants;
}
