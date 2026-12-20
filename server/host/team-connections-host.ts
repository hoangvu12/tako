// Whose connection a turn on a Team Cloud may use. The team's connections serve every turn; a `person` MCP server is
// offered to a turn only for the person it acts for (server/host/acting-person.ts), and only in that person's own
// private chat, where nobody else reads what it brings back. Work their own message started in a group chat or the bot's
// main chat reaches their own connections by being handed on (handOnFor): it opens in the receiving bot's chat with them,
// and the shared place gets only a line saying where the result is (acting-person.ts privateHandBack).
// Security: nothing else ever gets a member's connection: not another person's request or the work it hands on, not a
// turn someone else wrote into, not a chat anyone else reads, a routine or a webhook. Off a team nothing changes.
import { join } from "node:path";

import { audienceMember, type Audience } from "../audience.ts";
import type { CloudTeam, TeamRole } from "../cloud-team.ts";
import type * as Composio from "../composio.ts";
import type { AppConfig } from "../config.ts";
import type { McpServerSpec } from "../contracts.ts";
import { type McpOAuthManager, type McpSignInPhase, withoutPendingSignIn } from "../mcp-oauth.ts";
import { engineMcpSignIn } from "../mcp-oauth-proxy.ts";
import { isRemoteMcpServer, parseStoredMcpServer } from "../mcp-registry.ts";
import { ConnectionScopes, PeopleConnections, SCOPES_FILE } from "../team-connections.ts";
import { APP_TOOL_NAMES_ENV, APP_TOOLS_ENV, appToolsFor } from "../connector-app-tools.ts";
import type { ConnectorScopes } from "../../shared/connector-scopes.ts";

type Bot = { id: string; name: string; connectorTools?: Parameters<typeof Composio.mcpIntegration>[1]["connectorTools"]; connectorScopes?: ConnectorScopes };
type Integration = { command: string; args: string[]; env: Record<string, string> };
type McpBot = { id: string; name: string; mcpServers?: string[] };

export interface TeamConnectionsHostDeps {
  team: CloudTeam | null;
  dataDir: string;
  cfg: () => AppConfig;
  /** The Admin's origin (DUSK_CLOUD_ADMIN_URL): a member connects their own on their team's page there. */
  adminOrigin: string | null;
  harnessUrl: string;
  audienceOf(threadId: string): Audience;
  /** The person this turn generation acts for (the latest one when none is named), or null: server/host/acting-person.ts. */
  requester(threadId: string, generation?: string): string | null;
  /** What a person is called in a bot's words: the name they chose, else their address. */
  personName?(person: string): string | undefined;
  /** The members the Admin paired here, by person key, with their address and role (server/team-people.ts). */
  roster?(): ReadonlyArray<{ person: string; email: string; role: TeamRole }>;
  /** A `connectors` capability for this turn. */
  mint(capability: { botId: string; threadId: string; generation: string }): string;
  mcpOAuth: McpOAuthManager;
  /** The bot's enabled MCP servers, as policy allows them, before any sign-in is attached. */
  botMcp(bot: McpBot): Record<string, McpServerSpec>;
  /** Whether whoever started a member's sign-in (a session, or a chat's Sign in card) is still there to finish it. */
  isOwnerLive(owner: string): boolean;
  onSettled?(name: string, phase: McpSignInPhase, owner: string): void;
  /** An app sign-in page went out and has not landed yet: each turn reads the connected apps again meanwhile. */
  appSignInOpen?(): boolean;
  composio: Pick<typeof Composio, "configured" | "mcpIntegration" | "connectedServices">;
}

const list = (names: readonly string[]) => names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** How long a read of the connected apps stands, how soon a failed first read is tried again, and how long a turn waits
 * for the first answer. */
const APPS_FRESH_MS = 60_000, APPS_RETRY_MS = 10_000, FIRST_APPS_WAIT_MS = 3_000;

export function createTeamConnectionsHost(deps: TeamConnectionsHostDeps) {
  const team = deps.team;
  const scopes = new ConnectionScopes(join(deps.dataDir, SCOPES_FILE));
  /** The sign-in app an admin set for a server (config.json), read when a member signs in: never copied anywhere. */
  const teamServer = (name: string) => {
    const raw = deps.cfg().mcpServers?.[name];
    const parsed = raw === undefined ? null : parseStoredMcpServer(name, raw);
    return parsed?.ok ? parsed.server : null;
  };
  const people = new PeopleConnections({
    dataDir: deps.dataDir,
    clients: (name, url) => { const server = teamServer(name); return server && isRemoteMcpServer(server) && server.url === url ? server.oauth : undefined; },
    isOwnerLive: deps.isOwnerLive,
    ...(deps.onSettled ? { onSettled: deps.onSettled } : {}),
  });
  /** The connected apps. What is known is used at once, and read again in the background once it is a minute old. A turn
   * waits, at most a few seconds, only for the first answer and for a read after an app changed or while its sign-in is
   * open; a failed first read is tried again soon; `primeApps` reads them at start. */
  const entry: { at: number; apps: string[] | null; reading: Promise<void> | null; changed: boolean } = { at: -Infinity, apps: null, reading: null, changed: false };
  const appsConnected = async (): Promise<string[]> => {
    const changing = entry.changed || deps.appSignInOpen?.() === true;
    const read = () => deps.composio.connectedServices(deps.cfg()).then((services) => {
      entry.apps = Object.entries(services).filter(([, state]) => state.connected).map(([slug]) => slug);
    }, () => {}).finally(() => { entry.at = Date.now(); });
    if (changing || (!entry.reading && Date.now() - entry.at >= (entry.apps ? APPS_FRESH_MS : APPS_RETRY_MS))) {
      entry.changed = false;
      const reading: Promise<void> = (entry.reading ? entry.reading.then(read) : read()).finally(() => { if (entry.reading === reading) entry.reading = null; });
      entry.reading = reading;
    }
    if ((!entry.apps || changing) && entry.reading) {
      await Promise.race([entry.reading, new Promise<void>((resolve) => { setTimeout(resolve, FIRST_APPS_WAIT_MS).unref?.(); })]);
    }
    return entry.apps ?? [];
  };
  const withAppTools = async (bridge: Integration, bot: Bot, names: "dotted" | "plain"): Promise<Integration> => {
    const tools = appToolsFor(bot, await appsConnected());
    return tools.length ? { ...bridge, env: { ...bridge.env, [APP_TOOLS_ENV]: JSON.stringify(tools), [APP_TOOL_NAMES_ENV]: names } } : bridge;
  };
  const personMcp = () => (team ? scopes.person("mcp") : []);
  const link = () => (team && deps.adminOrigin ? `${deps.adminOrigin}/cloud/team/${encodeURIComponent(team.id)}` : null);
  const without = <T,>(servers: Record<string, T>, names: readonly string[]) =>
    Object.fromEntries(Object.entries(servers).filter(([name]) => !names.includes(name)));

  /** The member a turn acts for, in a chat nobody else reads: theirs. */
  const actingFor = (threadId: string, generation?: string): string | null => (team ? deps.requester(threadId, generation) : null);
  /** The member a turn may use the own connections of: the one it acts for, in their own private chat only. */
  const turnPerson = (threadId: string, generation?: string): string | null => {
    const member = team ? audienceMember(deps.audienceOf(threadId)) : null;
    return member && actingFor(threadId, generation) === member ? member : null;
  };
  const rosterEntry = (person: string) => deps.roster?.().find((entry) => entry.person === person);
  const nameOf = (person: string): string => deps.personName?.(person) || rosterEntry(person)?.email || people.emailOf(person) || "this person";
  /** An admin's page for who connects each app, where one can be connected for the whole team. */
  const appsPage = () => { const where = link(); return where ? `${where}/apps` : null; };
  const roleOf = (person: string): TeamRole | null => rosterEntry(person)?.role ?? null;
  const isAdmin = (person: string): boolean => roleOf(person) === "owner" || roleOf(person) === "admin";
  /** Where a person connects their own: an Owner's or Admin's are on the team's Apps page, a User's on their team home. */
  const ownPage = (person: string) => (isAdmin(person) ? appsPage() : link());
  /** How work a person started where others read reaches their own apps: handed on into a chat that is theirs alone. */
  const handOnHow = (who: string) => `To use it, hand that part on: to yourself with start_thread, or to a teammate with coordinate_bots. It runs in that bot's chat with ${who}, with ${who}'s own apps, and only a line saying where the result is comes back here: say only that here.`;

  /** Whether a person connected anything of their own here: a key or sign-in for a server. */
  const hasOwn = (person: string): boolean => personMcp().some((name) => {
    const server = teamServer(name);
    return Boolean(server && isRemoteMcpServer(server) && (people.key(person, name, server.url) || people.oauth(person).authState(name, server.url) === "signed-in"));
  });

  const personSpec = async (person: string, name: string, spec: Extract<McpServerSpec, { url: string }>): Promise<McpServerSpec | null> => {
    const manager = people.oauth(person);
    if (manager.authState(name, spec.url) === "signed-in") {
      const signedIn = (await engineMcpSignIn({ [name]: { ...spec, headers: {} } }, manager))[name];
      if (signedIn) return signedIn;
    }
    const key = people.key(person, name, spec.url);
    // The team's own headers never ride along: only this person's.
    return key ? { ...spec, headers: { [key.header]: key.value } } : null;
  };

  return {
    team,
    scopes,
    people,
    personMcp,
    link,
    turnPerson,
    nameOf,
    /** Off a Team Cloud, always; on one, the person this turn acts for is its owner or an admin, as Settings requires. */
    actsForAdmin(threadId: string, generation?: string): boolean {
      if (!team) return true;
      const person = actingFor(threadId, generation);
      return person !== null && isAdmin(person);
    },
    /** The person whose private chat work this turn hands on opens in, so it can use their own connections there: the
     * person the turn acts for, when they connected anything of their own. Null: it opens where it always did. */
    handOnFor(threadId: string, generation: string): string | null {
      const person = actingFor(threadId, generation);
      return person && hasOwn(person) ? person : null;
    },
    /** At start: the connected apps are read now, so the first turn need not wait for them. */
    primeApps(): void {
      if (deps.composio.configured(deps.cfg())) void appsConnected();
    },
    /** An app was connected, reconnected or removed: the next turn reads the connected apps before it mounts them. */
    appsChanged(): void {
      entry.changed = true;
    },

    /** The connected-apps bridge of a turn. `names`: how the engine spells the app tools' names. */
    async appsIntegrations(bot: Bot, threadId: string, generation: string, names: "dotted" | "plain" = "plain"): Promise<{ composio?: Integration }> {
      const bridge = await deps.composio.mcpIntegration(deps.cfg(), { harnessUrl: deps.harnessUrl, botId: bot.id, threadId, connectorTools: bot.connectorTools, commsToken: deps.mint({ botId: bot.id, threadId, generation }) });
      return bridge ? { composio: await withAppTools(bridge, bot, names) } : {};
    },

    /** A turn's MCP servers: the team's (never a `person` server's team credential), plus, in a turn that acts for a
     * member, the `person` servers they connected, with their own key or sign-in. What isn't mounted, prompt() says. */
    async turnMcp(bot: McpBot, threadId: string, generation: string): Promise<Record<string, McpServerSpec>> {
      const all = deps.botMcp(bot), names = personMcp();
      const out = await engineMcpSignIn(without(all, names), deps.mcpOAuth);
      const person = names.length ? turnPerson(threadId, generation) : null;
      if (!person) return out;
      for (const name of names) {
        const spec = all[name];
        if (!spec || !("url" in spec)) continue;
        const own = await personSpec(person, name, spec);
        if (own) out[name] = own;
      }
      return out;
    },

    /** The bot's servers with no conversation in view (the setup preview, approval keys, chat apps): the team's only. */
    engineMcp(bot: McpBot): Record<string, McpServerSpec> {
      return withoutPendingSignIn(without(deps.botMcp(bot), personMcp()), deps.mcpOAuth);
    },

    /** What the bot is told: in a turn that acts for a member, what is theirs and how to connect what isn't; in one that
     * acts for nobody, why none of these can be used and what the person can do. Empty off a team or with no `person`
     * server. */
    prompt(threadId: string, generation: string | undefined, mounted: { custom?: Record<string, unknown> }): string {
      const servers = personMcp();
      if (!team || !servers.length) return "";
      const person = turnPerson(threadId, generation);
      const acting = person ? null : actingFor(threadId, generation);
      if (acting) {
        const who = nameOf(acting);
        const these = `${list(servers)} ${servers.length === 1 ? "is" : "are"} each person's own in ${team.name}`;
        return hasOwn(acting)
          ? ` ${these}, used only in a chat that is theirs alone. Others read this chat, so ${who}'s own aren't here: what they bring back would be read here. If the task needs one, don't try it another way (the browser or another tool). ${handOnHow(who)}`
          : ` ${these}, and ${who} hasn't connected any yet. If the task needs one, don't try it another way (the browser or another tool): reply with one plain line and nothing more about it: "Connect your <name> here: ${ownPage(acting) ?? "your team's page in dusk cloud"}".`;
      }
      if (!person) {
        const where = appsPage();
        return ` ${list(servers)} ${servers.length === 1 ? "is" : "are"} each person's own in ${team.name}: ${servers.length === 1 ? "it works" : "they work"} for the person whose own message started the work, and this work doesn't act for one person (a routine, an outside app or a bot started it, or more than one person wrote in it). `
          + `If the task needs one, don't try it another way (the browser or another tool): reply with one plain line and nothing more about it: "<name> is each person's own, so I can't use it here. Ask me yourself and I'll use yours${where ? `, or an admin can connect <name> for the whole team: ${where}` : ""}."`;
      }
      const who = nameOf(person);
      const ownServers = servers.filter((name) => Object.hasOwn(mounted.custom ?? {}, name));
      const missing = servers.filter((name) => !ownServers.includes(name));
      const where = ownPage(person);
      return (ownServers.length ? ` The MCP ${ownServers.length === 1 ? "server" : "servers"} ${list(ownServers)} act${ownServers.length === 1 ? "s" : ""} as ${who}'s own account. They are used only for ${who}'s request: if someone else asks for something from them, say they are ${who}'s.` : "")
        + (missing.length ? ` Each person connects these for themselves, and ${who} hasn't connected ${missing.length === 1 ? "it" : "them"} yet, or their sign-in ended: ${list(missing)}. If the task needs one, don't try it another way (the browser or another tool): reply with one plain line and nothing more about it: "Connect your <name> here: ${where ?? "your team's page in dusk cloud"}".` : "");
    },

    /** Whose own account a tool call uses, for its step ("using Ada's Notion"): a `person` MCP server, in a turn that acts
     * for them. Empty for anything else. */
    toolWhose(threadId: string, generation: string | undefined, tool: string): { whose?: { person: string; app: string } } {
      const servers = personMcp();
      if (!team || !generation || !servers.length) return {};
      const server = /^mcp__(.+?)__(.+)$/.exec(tool)?.[1];
      if (server === undefined || !servers.includes(server)) return {};
      const spec = teamServer(server);
      const url = spec && isRemoteMcpServer(spec) ? spec.url : null;
      const person = turnPerson(threadId, generation);
      return person && url && (people.key(person, server, url) || people.oauth(person).authState(server, url) === "signed-in") ? { whose: { person: nameOf(person), app: server } } : {};
    },

    /** An MCP server was removed: every person's key and sign-in for it go, and it is the team's again if re-added. */
    forgetServer(name: string): void {
      people.forgetServer(name);
      if (scopes.scope("mcp", name) === "person") scopes.set("mcp", name, "team");
    },

    /** The public MCP sign-in callback: the team's flows first, then each member's own. */
    async mcpCallback(host: string | undefined, search: string): Promise<{ status: number; text: string }> {
      const shared = await deps.mcpOAuth.publicCallback(host, search);
      if (shared.status !== 400) return shared;
      for (const manager of people.liveManagers()) {
        const answer = await manager.publicCallback(host, search);
        if (answer.status !== 400) return answer;
      }
      return shared;
    },

    /** A person who left the team (host/team-member-left.ts): every connection, key and sign-in of theirs goes. */
    forgetPerson: (person: string) => people.forgetPerson(person),
  };
}

export type TeamConnectionsHost = ReturnType<typeof createTeamConnectionsHost>;
