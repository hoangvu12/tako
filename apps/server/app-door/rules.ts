import { changesApp, type AppCall } from "../../../packages/shared/app-calls.ts";
import type { ConnectorScopes } from "../../../packages/shared/connector-scopes.ts";
import type { ConnectorToolGrant } from "../../../packages/shared/wire.ts";

export interface AppBot {
  id: string;
  name: string;
  composio?: boolean;
  connectorScopes?: ConnectorScopes;
  connectorTools?: Record<string, ConnectorToolGrant>;
}

export interface AppRefusal {
  /** The row in the decision log. */
  rule: string;
  text: string;
}

const own = <T>(record: Record<string, T>, key: string): T | undefined => Object.hasOwn(record, key) ? record[key] : undefined;
const limited = (bot: AppBot): boolean => bot.connectorScopes !== undefined || bot.connectorTools !== undefined;

/** Whether the bot may use anything of this app: what finding, reading about and connecting an app ask. */
export function appRefusal(bot: AppBot, app: { id: string; label: string }): AppRefusal | null {
  if (bot.composio === false) return { rule: "apps-off", text: "Connected apps are off for this bot." };
  const closed = { text: `${bot.name} has no access to ${app.label}. The person can allow it in the bot's Access settings. Don't try again until they do.` };
  if (bot.connectorScopes && !own(bot.connectorScopes.apps, app.id)) return { rule: `scope:${app.id}:app`, ...closed };
  if (bot.connectorTools && !own(bot.connectorTools, app.id)) return { rule: `connectorTools.${app.id}`, ...closed };
  return null;
}

/** Whether the bot may make this call, by its own limits and by what a raw call may do. */
export function appCallRefusal(bot: AppBot, call: AppCall, app: { id: string; label: string; categories: readonly string[] }): AppRefusal | null {
  const refused = appRefusal(bot, app);
  if (refused) return refused;
  if (call.app.raw) return rawRefusal(bot, call, app);
  const grant = bot.connectorTools && own(bot.connectorTools, app.id);
  if (grant && grant.tools !== "*" && !grant.tools.includes(call.app.action)) {
    return { rule: `connectorTools.${app.id}`, text: `${bot.name} may not use "${call.app.label}" in ${app.label}. The person can allow it in the bot's Access settings.` };
  }
  if (bot.connectorScopes?.apps[app.id] === "read" && changesApp(call)) {
    return { rule: `scope:${app.id}:write`, text: `${bot.name} may only read in ${app.label}, and "${call.app.label}" changes something there. The person can allow it in the bot's Access settings.` };
  }
  return null;
}

const TAKES_PAYMENTS = /payment|commerce/i;

function rawRefusal(bot: AppBot, call: AppCall, app: { id: string; label: string; categories: readonly string[] }): AppRefusal | null {
  if (limited(bot)) return { rule: `raw:${app.id}:limited`, text: `A direct API call can't be checked against ${bot.name}'s limits. Use one of ${app.label}'s own actions.` };
  if (changesApp(call) && app.categories.some((category) => TAKES_PAYMENTS.test(category))) {
    return { rule: `raw:${app.id}:payments`, text: `${app.label} takes payments, so a direct API call may only read there. Use one of its own actions.` };
  }
  const input = call.arguments && typeof call.arguments === "object" ? call.arguments as Record<string, unknown> : {};
  const url = input.url && typeof input.url === "object" ? (input.url as { url?: unknown }).url : input.url;
  if (typeof url !== "string" || !/^\/(?![/\\])/.test(url)) {
    return { rule: `raw:${app.id}:address`, text: `Give the path of ${app.label}'s API, starting with a single "/". Tako adds the address and the sign-in.` };
  }
  return null;
}
