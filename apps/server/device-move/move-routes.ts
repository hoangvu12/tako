const ALLOWED: ReadonlyArray<{ methods: readonly string[]; path: RegExp }> = [
  { methods: ["GET"], path: /^\/api\/auth\/session$/u },
  { methods: ["POST"], path: /^\/api\/auth\/logout$/u },
  { methods: ["GET"], path: /^\/api\/cloud-send$/u },
  { methods: ["GET"], path: /^\/api\/cloud-send\/manifest$/u },
  { methods: ["GET", "POST"], path: /^\/api\/cloud-send\/files$/u },
  { methods: ["PUT"], path: /^\/api\/cloud-send\/kind$/u },
  { methods: ["GET", "POST"], path: /^\/api\/cloud-send\/chats$/u },
  { methods: ["POST"], path: /^\/api\/cloud-send\/chats\/(?:attachments|settings|owner|verify)$/u },
  { methods: ["POST"], path: /^\/api\/cloud-send\/chats\/attachment\/[A-Za-z0-9-]{1,80}\.[A-Za-z0-9]{1,10}$/u },
  { methods: ["POST"], path: /^\/api\/attachments$/u },
  { methods: ["POST"], path: /^\/api\/bots$/u },
  { methods: ["PATCH"], path: /^\/api\/bots\/(?<bot>[\w-]+)$/u },
  { methods: ["POST"], path: /^\/api\/bots\/(?<bot>[\w-]+)\/skill-template$/u },
  { methods: ["GET"], path: /^\/api\/bots\/(?<bot>[\w-]+)\/skills$/u },
  { methods: ["GET", "PATCH", "DELETE"], path: /^\/api\/bots\/(?<bot>[\w-]+)\/skills\/[a-z0-9-]{1,64}$/u },
];

/** Why a bot's move may not make this request; null when it may. Its own bot's routes only, and its files only by the bot's
 * own folders. */
export function moveInRefusal(bot: string, method: string, path: string, url: URL): string | null {
  const upper = method.toUpperCase();
  const rule = ALLOWED.find((entry) => entry.methods.includes(upper) && entry.path.test(path));
  const refused = "This move only reaches its own bot.";
  if (!rule) return refused;
  const named = rule.path.exec(path)?.groups?.bot;
  if (named !== undefined && named !== bot) return refused;
  if (path === "/api/cloud-send/files") {
    if (upper === "GET" && url.searchParams.has("path")) return refused;
    const target = url.searchParams.get("path");
    if (upper === "POST" && !(target?.startsWith(`workspaces/${bot}/`) || target?.startsWith(`task-workspaces/${bot}/`))) return refused;
  }
  return null;
}
