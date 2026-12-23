import type { ConnectorToolGrant } from "../../../../packages/shared/wire";
import type { AppActionListing } from "../../../../packages/shared/connected-apps";

/** A newer server may widen the shape: render unknown grants read-only, never round-trip a guess through a PATCH. */
export function isConnectorToolGrantShape(value: unknown): value is ConnectorToolGrant {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const tools = (value as { tools?: unknown }).tools;
  if (tools === "*") return true;
  return Array.isArray(tools)
    && tools.length > 0
    && tools.every((tool): tool is string => typeof tool === "string" && tool.length > 0);
}

export function isConnectorToolsRecordShape(value: unknown): value is Record<string, ConnectorToolGrant> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.values(value).every((grant) => isConnectorToolGrantShape(grant));
}

/** Saved action names this app no longer has. A list of only these gives the bot nothing until someone picks again. */
export function unknownGrantActions(grants: unknown, slug: string, actions: readonly AppActionListing[]): string[] {
  if (!isConnectorToolsRecordShape(grants)) return [];
  const tools = grants[slug]?.tools;
  if (!Array.isArray(tools)) return [];
  const names = new Set(actions.map((action) => action.name));
  return tools.filter((tool) => !names.has(tool));
}

export type ConnectorAccessLevel = "all" | "partial" | "none";

export interface ConnectorServiceAccess {
  level: ConnectorAccessLevel;
  count: number;
  editable: boolean;
}

export function connectorServiceAccess(
  grants: unknown,
  slug: string,
): ConnectorServiceAccess {
  if (grants === undefined || grants === null) return { level: "all", count: 0, editable: true };
  if (typeof grants !== "object" || Array.isArray(grants)) {
    return { level: "partial", count: 0, editable: false };
  }
  const record = grants as Record<string, unknown>;
  const editable = isConnectorToolsRecordShape(record);
  const grant = record[slug];
  if (grant === undefined) return { level: "none", count: 0, editable };
  if (!isConnectorToolGrantShape(grant)) return { level: "partial", count: 0, editable: false };
  if (grant.tools === "*") return { level: "all", count: 0, editable };
  return { level: "partial", count: grant.tools.length, editable };
}

export type ConnectorGrantsState = "off" | "full" | "partial" | "none" | "unreadable";

export function connectorGrantsState(bot: { composio?: boolean; connectorTools?: unknown }): ConnectorGrantsState {
  if (bot.composio === false) return "off";
  const grants = bot.connectorTools;
  if (grants === undefined || grants === null) return "full";
  if (typeof grants !== "object" || Array.isArray(grants)) return "unreadable";
  const entries = Object.entries(grants as Record<string, unknown>);
  if (!entries.length) return "none";
  if (!entries.every(([, grant]) => isConnectorToolGrantShape(grant))) return "unreadable";
  return "partial";
}

export function withServiceGrant(
  current: unknown,
  slug: string,
  next: { tools: "*" | string[] } | null,
  knownSlugs: readonly string[] = [],
): Record<string, ConnectorToolGrant> | undefined {
  if (current !== undefined && current !== null && !isConnectorToolsRecordShape(current)) return undefined;
  const record: Record<string, ConnectorToolGrant> =
    current && typeof current === "object" && !Array.isArray(current)
      ? { ...(current as Record<string, ConnectorToolGrant>) }
      // No record means every connected app keeps every tool. Seed that "all"
      // for the apps we know about, so restricting one app leaves the others
      // alone instead of silently emptying them.
      : Object.fromEntries(knownSlugs.map((known) => [known, { tools: "*" as const }]));
  if (next === null) delete record[slug];
  else record[slug] = { tools: next.tools };
  return record;
}
