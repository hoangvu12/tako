import { buysWithApp, changesApp, onlyGets, type AppCall } from "../../../packages/shared/app-calls.ts";
import type { ConnectorScopes } from "../../../packages/shared/connector-scopes.ts";
import type { AppActionListing } from "../../../packages/shared/connected-apps.ts";
import type { ConnectorToolGrant } from "../../../packages/shared/wire.ts";

export interface AppBot {
  id: string;
  name: string;
  composio?: boolean;
  connectorScopes?: ConnectorScopes;
  connectorTools?: Record<string, ConnectorToolGrant>;
}

export interface AppRefusal {
  rule: string;
  text: string;
}

export interface LimitedApp {
  id: string;
  label: string;
  categories: readonly string[];
  actions: readonly AppActionListing[];
}

const own = <T>(record: Record<string, T>, key: string): T | undefined => Object.hasOwn(record, key) ? record[key] : undefined;
const limited = (bot: AppBot): boolean => bot.connectorScopes !== undefined || bot.connectorTools !== undefined;

export function appRefusal(bot: AppBot, app: { id: string; label: string }): AppRefusal | null {
  if (bot.composio === false) return { rule: "apps-off", text: "Connected apps are off for this bot." };
  const closed = { text: `${bot.name} has no access to ${app.label}. The person can allow it in the bot's Access settings. Don't try again until they do.` };
  if (bot.connectorScopes && !own(bot.connectorScopes.apps, app.id)) return { rule: `scope:${app.id}:app`, ...closed };
  if (bot.connectorTools && !own(bot.connectorTools, app.id)) return { rule: `connectorTools.${app.id}`, ...closed };
  return null;
}

export function appEventRefusal(bot: AppBot, app: { id: string; label: string }, signsUp: boolean): AppRefusal | null {
  const refused = appRefusal(bot, app);
  if (refused) return refused;
  const grant = bot.connectorTools && own(bot.connectorTools, app.id);
  if (grant && grant.tools !== "*") return { rule: `connectorTools.${app.id}`, text: `${bot.name} may only use some of ${app.label}'s actions, and an event could show it more. The person can allow all of ${app.label} in the bot's Access settings.` };
  if (signsUp && bot.connectorScopes?.apps[app.id] === "read") return { rule: `scope:${app.id}:write`, text: `${bot.name} may only read in ${app.label}, and being told right away adds a webhook there. The person can allow it in the bot's Access settings.` };
  return null;
}

export function appCallRefusal(bot: AppBot, call: AppCall, app: LimitedApp): AppRefusal | null {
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

const takesPayments = (call: AppCall, app: LimitedApp): boolean =>
  app.categories.some((category) => /payment|commerce/i.test(category))
  || app.actions.some(({ name: action, label, effect, raw }) => buysWithApp({ ...call, app: { ...call.app, action, label, effect, raw } }));

function rawRefusal(bot: AppBot, call: AppCall, app: LimitedApp): AppRefusal | null {
  if (limited(bot)) return { rule: `raw:${app.id}:limited`, text: `A direct API call can't be checked against ${bot.name}'s limits. Use one of ${app.label}'s own actions.` };
  if (!onlyGets(call) && takesPayments(call, app)) {
    return { rule: `raw:${app.id}:payments`, text: `${app.label} takes payments, so a direct API call may only read there. Use one of its own actions.` };
  }
  return null;
}
