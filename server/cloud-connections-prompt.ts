// What a bot is told about the connections it reaches for that need the person, read from this server's own state on
// each turn: an MCP server that needs a sign-in here, and connected apps assigned to the bot but not connected here.
import { setTimeout as sleep } from "node:timers/promises";

import type { ConnectorToolGrant } from "../shared/wire.ts";
import { toolkitName } from "./activity.ts";
import type { McpAuthState } from "./mcp-oauth.ts";
import { isRemoteMcpServer, mcpServerServes, parseStoredMcpServer } from "./mcp-registry.ts";

const COMPOSIO_TTL_MS = 20_000;
const TURN_WAITS_FOR_READ_MS = 3_000;
const SLUG = /^[a-z0-9_][a-z0-9_-]{0,80}$/u;

export interface ConnectionPromptSources {
  mcpServers(): Record<string, unknown> | undefined;
  mcpAuth(name: string, url: string): McpAuthState;
  /** Which of these connected apps are connected here now. */
  composioConnected(slugs: string[]): Promise<Record<string, boolean>>;
}

export type ConnectionPromptBot = { id: string; mcpServers?: string[]; composio?: boolean; connectorTools?: Record<string, ConnectorToolGrant> };

export function createConnectionPrompt(sources: ConnectionPromptSources): (bot: ConnectionPromptBot) => Promise<string> {
  const known = new Map<string, { at: number; connected: boolean }>();
  let reading: Promise<void> | null = null;
  let failedAt = 0;
  const seenConnectedLately = (entry: { at: number; connected: boolean } | undefined) => entry?.connected === true && Date.now() - entry.at <= COMPOSIO_TTL_MS;

  async function connected(slugs: string[]): Promise<Array<[string, boolean]>> {
    const unsure = slugs.filter((slug) => !seenConnectedLately(known.get(slug)));
    if (unsure.length && !reading && Date.now() - failedAt > COMPOSIO_TTL_MS) {
      reading = sources.composioConnected(unsure)
        .then((answer) => { const at = Date.now(); for (const slug of unsure) known.set(slug, { at, connected: answer[slug] === true }); })
        .catch(() => { failedAt = Date.now(); })
        .finally(() => { reading = null; });
    }
    if (unsure.length && reading) await Promise.race([reading, sleep(TURN_WAITS_FOR_READ_MS, undefined, { ref: false })]);
    return slugs.flatMap((slug): Array<[string, boolean]> => { const entry = known.get(slug); return entry ? [[slug, entry.connected]] : []; });
  }

  return async (bot) => {
    const signedOut: string[] = [];
    for (const [name, raw] of Object.entries(sources.mcpServers() ?? {})) {
      if (bot.mcpServers !== undefined && !bot.mcpServers.includes(name)) continue;
      const parsed = parseStoredMcpServer(name, raw);
      if (!parsed.ok || !parsed.server.enabled || !mcpServerServes(parsed.server, bot.id)) continue;
      const server = parsed.server;
      if (!server.runsOn && isRemoteMcpServer(server)) {
        const auth = sources.mcpAuth(name, server.url);
        if (auth === "needs-sign-in" || (auth === "none" && server.oauth)) signedOut.push(name);
      }
    }
    const granted = bot.composio === false ? [] : Object.keys(bot.connectorTools ?? {});
    const apps = (await connected(granted.filter((slug) => SLUG.test(slug)))).filter(([, on]) => !on).map(([slug]) => toolkitName(slug.toUpperCase()));
    return [
      signedOut.length ? ` Signed out right now: the MCP server${signedOut.length > 1 ? "s" : ""} ${signedOut.join(", ")}. When a task needs one, tell the person in one line to sign in to it in Takodachi's Apps; do not try its tools until then.` : "",
      apps.length ? ` Assigned to this bot but not connected right now: ${apps.join(", ")}. Do not offer or try their tools; when a task needs one, call COMPOSIO_MANAGE_CONNECTIONS for it, which shows the person a card to connect it, and end the turn.` : "",
    ].join("");
  };
}
