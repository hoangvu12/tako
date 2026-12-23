// Which config.json MCP servers each bot's turns start: every bot's and the bot's own, minus any that does not start or,
// for a URL server with no sign-in, does not answer.
import { existsSync } from "node:fs";
import { join } from "node:path";

import { writeFileAtomic } from "../atomic.ts";
import type { AppConfig } from "../config.ts";
import { launcherOf } from "../cloud-connections.ts";
import { customMcpServers } from "../config.ts";
import { readAccountChoices } from "../connector-account-choice.ts";
import type { McpServerSpec, RemoteMcpSpec, SendTurnInput, StdioMcpSpec } from "../contracts.ts";
import { addBotMcpServer, claimBotMcpServers, keepForBot, withBotMcpServersOff, withoutBotMcpServers, type BotKept, type BotMcpServerAdd, type McpAudience } from "../mcp-bot-servers.ts";
import { withChosenAppAccounts } from "../mcp-app-accounts.ts";
import { MCP_RESTART_ENV } from "../mcp-app-catalog.ts";
import { createMcpHealth, nameList, toolLabel, type McpHealthDeps } from "../mcp-health.ts";
import { MAX_REMOTE_MCP_BYTES, McpHttpError, McpRpcError, REMOTE_MCP_STARTUP_MS, RemoteMcpClient } from "../mcp-http.ts";
import { probeMcpServer, sendsCredentials } from "../mcp-probe.ts";
import { isRemoteMcpServer, parseStoredMcpServer, type StoredStdioMcpServer } from "../mcp-registry.ts";
import { OWN_FILE_SOURCE, STARTS_OWN_FILE, type OwnMcpServers } from "../own-mcp-servers.ts";
import type { OwnMcpServerRow } from "../../../packages/shared/own-mcp-servers.ts";
import { canUseMcpServer } from "../../../packages/shared/tool-scope.ts";

type Bot = { id: string; name: string; mcpServers?: string[]; mcpServersOff?: string[]; toolScope?: unknown };
type CodexEntry = NonNullable<SendTurnInput["codexMcpEntries"]>[number];

export interface McpServersHostDeps {
  dataDir: string;
  cfg(): AppConfig;
  persist(next: Record<string, unknown>): void;
  bots(): readonly Bot[];
  /** One plain line for the person about `bot`. */
  tell(text: string, bot: { id: string; name: string }): void;
  /** Whether this bot's AI starts config.json servers at all. */
  startsServers(botId: string): boolean;
  /** Whether bots' turns run boxed here, each seeing only its own folders. */
  boxed(): boolean;
  /** Whether a URL server is checked like a command server: true only when nothing but its address and saved headers
   * reach it (no sign-in, no person's own key), so a failed check means it is down, not that someone is signed out. */
  checksUrl?(name: string, server: RemoteMcpSpec): boolean;
  /** The servers of the person's own AI apps on this computer. */
  own(): OwnMcpServers;
  needsSignIn(name: string, url: string): boolean;
  /** The server at `url` refused a request without a sign-in. */
  requireSignIn(name: string, url: string): void;
  start?: McpHealthDeps["start"];
}

const CLAIMED_FILE = (dataDir: string) => join(dataDir, "mcp-bot-servers.json");

/** A package runner fetches its program the first time it starts, and later starts are quick: its check waits for that. */
const PACKAGE_RUNNERS: ReadonlySet<string> = new Set(["uvx", "npx", "bunx", "pipx", "pnpm", "uv"]);
const PACKAGE_START_MS = 120_000;
export const startCheckTimeout = (command: string): number | undefined => (PACKAGE_RUNNERS.has(launcherOf(command)) ? PACKAGE_START_MS : undefined);

/** What the person hears once when servers in one bot's folder became that bot's own. */
export function claimedNotice(botName: string, names: readonly string[]): string {
  const tools = names.toSorted().map(toolLabel);
  return tools.length === 1
    ? `The ${tools[0]} tool only works for ${botName}, so it's off for your other bots.`
    : `The ${nameList(tools)} tools only work for ${botName}, so they're off for your other bots.`;
}

/** The enabled command servers this computer starts, by name, with the bot each is for. */
export function enabledCommandServers(cfg: AppConfig): Record<string, StdioMcpSpec & { bot?: string }> {
  const out: Record<string, StdioMcpSpec & { bot?: string }> = {};
  for (const [name, raw] of Object.entries(cfg.mcpServers ?? {})) {
    const parsed = parseStoredMcpServer(name, raw);
    if (!parsed.ok || isRemoteMcpServer(parsed.server) || !parsed.server.enabled || parsed.server.runsOn) continue;
    const { command, args, env, bot } = parsed.server;
    out[name] = { command, args, env, ...(bot ? { bot } : {}) };
  }
  return out;
}

/** An engine keeps a command server's process across turns and starts a new one only when its spec changes (Claude Code,
 * for its warm session), so a restart has to show in the spec. Counted since this server started: its processes go with it. */
function withRestarts(servers: Record<string, McpServerSpec>, restarts: ReadonlyMap<string, number>): Record<string, McpServerSpec> {
  return Object.fromEntries(Object.entries(servers).map(([name, server]) => {
    const count = restarts.get(name);
    return [name, count && "command" in server ? { ...server, env: { ...server.env, [MCP_RESTART_ENV]: String(count) } } : server];
  }));
}

/** The enabled URL servers turns reach directly, by name: every bot's, never another computer's. */
export function enabledUrlServers(cfg: AppConfig, checks: (name: string, server: RemoteMcpSpec) => boolean): Record<string, RemoteMcpSpec> {
  const out: Record<string, RemoteMcpSpec> = {};
  for (const [name, raw] of Object.entries(cfg.mcpServers ?? {})) {
    const parsed = parseStoredMcpServer(name, raw);
    if (!parsed.ok || !isRemoteMcpServer(parsed.server) || !parsed.server.enabled || parsed.server.runsOn || parsed.server.oauth) continue;
    const { type, url, headers } = parsed.server;
    if (checks(name, { type, url, headers })) out[name] = { type, url, headers };
  }
  return out;
}

/** A URL server that answers the MCP handshake, even to refuse its keys or ask for a sign-in, is up: the proxy says why a
 * call fails. Only an address that cannot be reached, a timeout or an HTTP error leaves it out. The handshake alone, so
 * the check never lists tools on top of the app catalog's own probe. */
export async function urlServerAnswers(server: RemoteMcpSpec, timeoutMs: number = REMOTE_MCP_STARTUP_MS): Promise<{ ok: true; refused?: true } | { ok: false; error: string }> {
  const client = new RemoteMcpClient(server, { maxBytes: MAX_REMOTE_MCP_BYTES });
  const deadline = AbortSignal.timeout(timeoutMs);
  try {
    await client.initialize("Takodachi", deadline);
    return { ok: true };
  } catch (error) {
    if (error instanceof McpRpcError) return { ok: true };
    if (error instanceof McpHttpError && error.kind === "status") {
      return error.status === 401 ? { ok: true, refused: true } : error.status === 403 ? { ok: true } : { ok: false, error: `The server answered HTTP ${error.status}. Check the address and headers.` };
    }
    if (deadline.aborted) return { ok: false, error: "The server did not answer in time." };
    if (error instanceof McpHttpError && error.kind === "protocol") return { ok: false, error: "The server did not answer as an MCP server." };
    return { ok: false, error: "Could not reach this address. Check the URL and your network." };
  } finally {
    await client.close().catch(() => {});
  }
}

export function createMcpServersHost(deps: McpServersHostDeps) {
  const ownSpecs = (): Record<string, McpServerSpec> =>
    Object.fromEntries(Object.entries(deps.own().servers).flatMap(([name, { spec }]) => (spec === "value-missing" ? [] : [[name, spec]])));
  const added = (bot: Bot): Record<string, McpServerSpec> =>
    withChosenAppAccounts(customMcpServers(deps.cfg(), bot.mcpServers, bot.id), bot.id, readAccountChoices(deps.dataDir));
  const configured = (bot: Bot): Record<string, McpServerSpec> =>
    ({ ...Object.fromEntries(Object.entries(ownSpecs()).filter(([name]) => !bot.mcpServersOff?.includes(name))), ...added(bot) });
  /** None on an AI that starts no servers, and only those its tool selection reaches. */
  const started = (bot: Bot): string[] => (deps.startsServers(bot.id) ? Object.keys(configured(bot)).filter((name) => canUseMcpServer(bot.toolScope, name)) : []);
  const asBot = (botId: string) => {
    const own = join(deps.dataDir, "workspaces", botId);
    return { id: botId, cwd: existsSync(own) ? own : deps.dataDir };
  };
  const start: McpHealthDeps["start"] = deps.start ?? (async (name, server, botId) => {
    if ("url" in server) {
      const answer = await urlServerAnswers(server);
      if (answer.ok && answer.refused && Object.hasOwn(deps.own().servers, name) && !sendsCredentials(server)) deps.requireSignIn(name, server.url);
      return answer;
    }
    const result = await probeMcpServer({ ...server, enabled: true }, startCheckTimeout(server.command), undefined, { asBot: asBot(botId) });
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  });
  const checks = createMcpHealth({
    file: join(deps.dataDir, "mcp-health.json"),
    servers: () => ({
      ...Object.fromEntries(Object.entries(ownSpecs()).flatMap(([name, spec]) => ("url" in spec && !deps.checksUrl?.(name, spec) ? [] : [[name, { ...spec, background: true as const }]]))),
      ...(deps.checksUrl ? enabledUrlServers(deps.cfg(), deps.checksUrl) : {}), ...enabledCommandServers(deps.cfg()),
    }),
    users: (name) => deps.bots().filter((bot) => started(bot).includes(name)),
    start,
    tell: deps.tell,
  });
  const restarts = new Map<string, number>();
  const health = { ...checks, changed(name: string): void { restarts.set(name, (restarts.get(name) ?? 0) + 1); checks.changed(name); } };

  const withoutOwn = <T extends Bot>(bot: T): T => ({ ...bot, mcpServersOff: Object.keys(deps.own().servers) });
  const ownRows = (): OwnMcpServerRow[] => Object.entries(deps.own().servers).map(([name, { source, spec }]) => {
    const problem = spec === "value-missing" ? "value-missing" as const
      : "url" in spec && deps.needsSignIn(name, spec.url) ? "sign-in" as const
        : health.offFor(name).length ? "not-starting" as const : undefined;
    return { name, source, ...(problem ? { problem } : {}) };
  });

  return {
    health,
    ownRows,
    /** `bot` without any server of the person's own AI apps: for a guest's turn, and for what another computer is sent. */
    withoutOwn,
    /** The bot's servers as `threadBot`'s turn sees them. A thread this computer runs for a bot that lives on another takes
     * this computer's own servers but those off for the bot, and the app's from what the bot's computer sent (`carried`). */
    turnBot<T extends Bot>(threadBot: T, { guest, carried }: { guest: boolean; carried?: { mcpServersOff?: string[] } }): T {
      const bot = carried ? { ...threadBot, mcpServers: [], mcpServersOff: carried.mcpServersOff } : threadBot;
      return guest || (carried && !carried.mcpServersOff) ? withoutOwn(bot) : bot;
    },
    /** What a turn of `bot` tells Claude and Codex about the person's own servers. `carried` are the ones its computer sent. */
    turnFields(bot: Bot, carried: Readonly<Record<string, unknown>> = {}): Pick<SendTurnInput, "ownMcpNames" | "codexMcpEntries" | "claudeMcpNames"> {
      const { servers, entries } = deps.own();
      const addedToBot = added(bot);
      const on = (name: string) => (Object.hasOwn(servers, name) ? !bot.mcpServersOff?.includes(name) : Object.hasOwn(addedToBot, name));
      return {
        ownMcpNames: Object.keys(servers).filter((name) => !Object.hasOwn(carried, name)),
        codexMcpEntries: entries.filter((entry) => entry.source === "codex")
          .map(({ theirName, name, same }): CodexEntry => ({ theirName, on: on(name), ...(same ? { standsFor: name } : {}) })),
        claudeMcpNames: entries.filter((entry) => entry.source === "claudeCode" && entry.theirName !== entry.name)
          .map(({ theirName, name }): [string, string] => [theirName, name]),
      };
    },
    /** The own servers on `bot`'s page. `locked`: its AI starts the server from its own file, so it can't be off. */
    ownForBot(bot: Pick<Bot, "mcpServersOff">, engineKind: string): Array<OwnMcpServerRow & { on: boolean; locked?: true }> {
      const source = OWN_FILE_SOURCE[engineKind];
      const locked = new Set(deps.own().entries.flatMap((entry) => (entry.source === source ? [entry.name] : [])));
      return ownRows().map((row) => ({ ...row, on: locked.has(row.name) || !bot.mcpServersOff?.includes(row.name), ...(locked.has(row.name) ? { locked: true as const } : {}) }));
    },
    startsOwnFile: (engineKind: string): boolean => STARTS_OWN_FILE.has(engineKind),
    /** A server as config.json would keep it: the app's own entry, or one from the person's AI apps. */
    stored(name: string): unknown {
      return deps.cfg().mcpServers?.[name] ?? ownSpecs()[name];
    },
    /** How Test starts a command server: as the turns of its bot, or of any bot. */
    probeAs: (server: { bot?: string }) => (server.bot ? asBot(server.bot) : {}),
    mounted: (bot: Bot): Record<string, McpServerSpec> => withRestarts(health.usable(bot.id, configured(bot)), restarts),
    prepare: (bot: Bot): Promise<void> => health.prepare(bot.id, started(bot)),
    off: (bot: Bot) => health.off(bot.id, started(bot)),
    listing: <T extends { name: string }>(server: T): T & { offFor?: string[] } => {
      const offFor = health.offFor(server.name);
      return offFor.length ? { ...server, offFor } : server;
    },
    botAdd: (current: Record<string, unknown>, body: unknown, botId: string, audience: McpAudience): BotMcpServerAdd => addBotMcpServer(current, body, botId, deps.dataDir, deps.boxed(), audience),
    botKeep: (server: StoredStdioMcpServer, botId: string): BotKept => keepForBot(server, botId, deps.dataDir, deps.boxed()),
    botDeleted(botId: string): void {
      const next = withoutBotMcpServers(deps.cfg().mcpServers, botId);
      if (next) deps.persist(next);
    },
    botLeft(botId: string): void {
      const next = withBotMcpServersOff(deps.cfg().mcpServers, botId);
      if (next) deps.persist(next);
    },
    /** At start: the first time bots run boxed here, servers in one existing bot's folders become its own (said once);
     * then every server is checked. A server added after that stays as it was added. */
    boot(): void {
      if (deps.boxed() && !existsSync(CLAIMED_FILE(deps.dataDir))) {
        const bots = deps.bots();
        const claimed = claimBotMcpServers(deps.cfg().mcpServers, deps.dataDir, (botId) => bots.some((bot) => bot.id === botId));
        if (claimed) deps.persist(claimed.next);
        writeFileAtomic(CLAIMED_FILE(deps.dataDir), JSON.stringify({ claimedAt: Date.now() }), { mode: 0o600 });
        for (const [botId, names] of Object.entries(claimed?.claimed ?? {})) {
          const bot = bots.find((candidate) => candidate.id === botId);
          if (bot && bots.length > 1) deps.tell(claimedNotice(bot.name, names), bot);
        }
      }
      health.checkAll();
    },
  };
}

export type McpServersHost = ReturnType<typeof createMcpServersHost>;
