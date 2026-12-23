export const APPS_SERVER = "apps";

const SERVERS_IN_SAVED_CHATS_AND_LIMITS: readonly string[] = [APPS_SERVER, "composio", "own_apps"];
export const isConnectedAppsServer = (server: string): boolean => SERVERS_IN_SAVED_CHATS_AND_LIMITS.includes(server);

export const PLAIN_APP_TOOLS = [
  "gmail.search_emails", "gmail.search_threads", "gmail.read_email", "gmail.read_email_thread", "gmail.list_drafts", "gmail.read_draft",
  "gmail.create_draft", "gmail.update_draft", "gmail.send_email", "googlecalendar.list_events", "googlecalendar.list_calendars",
] as const;
export type PlainAppTool = (typeof PLAIN_APP_TOOLS)[number];

export interface UsedAppAction { app: string; action: string }

const APPS_PREFIX = /^(?:mcp__)?(?:duskbot_)?apps__?/;
const ONE_APP = /^(gmail|googlecalendar)[._]([a-z_]+)$/;
const TOP_LEVEL_FIELD = (name: string) => new RegExp(`^ {2}"${name}": "([^"\\\\]+)"`, "m");

function fieldsOf(input: unknown): Record<string, unknown> {
  if (typeof input !== "string") return input && typeof input === "object" ? input as Record<string, unknown> : {};
  try {
    return fieldsOf(JSON.parse(input));
  } catch {
    return { app: TOP_LEVEL_FIELD("app").exec(input)?.[1], action: TOP_LEVEL_FIELD("action").exec(input)?.[1] };
  }
}

export const usedActionName = ({ app, action }: UsedAppAction): string => `${app}/${action}`;

export function usedActionNamed(name: string): UsedAppAction | null {
  const parts = /^([a-z0-9][a-z0-9_-]*)\/([A-Za-z][\w-]*)$/.exec(name);
  return parts && { app: parts[1]!, action: parts[2]! };
}

export function usedAppAction(name: string, input?: unknown): UsedAppAction | null {
  const tool = name.replace(APPS_PREFIX, "");
  const own = ONE_APP.exec(tool);
  if (own) return { app: own[1]!, action: own[2]! };
  if (tool !== "run_app_action") return null;
  const { app, action } = fieldsOf(input);
  return typeof app === "string" && app && typeof action === "string" && action ? { app, action } : null;
}

const words = (text: string): string[] => text.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);

export function actionWordsWithoutAppName({ app, action }: UsedAppAction): string[] {
  const name = words(app).join(""), all = words(action);
  let start = "";
  for (const [index, word] of all.entries()) {
    start += word;
    if (start === name && index + 1 < all.length) return all.slice(index + 1);
    if (!name.startsWith(start)) break;
  }
  return all;
}
