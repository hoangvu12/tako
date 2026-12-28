import type { ConnectorScope, ConnectorScopes } from "../../../../packages/shared/connector-scopes";
import type { ConnectorToolGrant } from "../../../../packages/shared/wire";
import { isConnectorToolsRecordShape } from "./connector-grants";

interface AccessBot {
  composio?: boolean;
  connectorScopes?: ConnectorScopes;
  connectorTools?: Record<string, ConnectorToolGrant>;
}

function toolsLeaveOut(bot: AccessBot, slug: string): boolean {
  return isConnectorToolsRecordShape(bot.connectorTools) && !Object.hasOwn(bot.connectorTools, slug);
}

export function botAppScope(bot: AccessBot, slug: string): ConnectorScope | null {
  if (bot.composio === false || toolsLeaveOut(bot, slug)) return null;
  if (!bot.connectorScopes) return "write";
  return bot.connectorScopes.apps[slug] ?? null;
}
