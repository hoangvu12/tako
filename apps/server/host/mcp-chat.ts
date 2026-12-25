// MCP servers from the chat: the mcp_server route for one bot in one conversation, the card a change waits on below Full
// access, the Sign in card, and the servers as Settings lists them.
import { existsSync } from "node:fs";
import type { ServerResponse } from "node:http";

import { canUseMcpServer } from "../../../packages/shared/tool-scope.ts";
import { DATA_DIR, type AppConfig } from "../config.ts";
import { appendDecision } from "../decision-log.ts";
import { json } from "../harness/http.ts";
import { mcpOAuthRedirectUri, type McpOAuthManager } from "../mcp-oauth.ts";
import { listMcpServers } from "../mcp-registry.ts";
import type { RequestAuth } from "../request-auth.ts";
import { applyMcpChange, askMcpServerForThread, showMcpActivity, type InternalMcpDeps } from "../routes/internal-mcp.ts";
import type { BotRecord, Store } from "../store.ts";
import { addThreadMcpServer, withThreadMcp } from "../thread-picks.ts";
import { workspaceDir } from "../workspace.ts";
import type { McpConfig } from "./mcp-config.ts";
import { McpRequestService } from "./mcp-requests.ts";
import type { McpServersHost } from "./mcp-servers-host.ts";
import { createMcpSignInCards } from "./mcp-sign-in-cards.ts";
import type { SecretCards } from "./secret-cards.ts";

export interface McpChatDeps {
  store: Store;
  cfg: AppConfig;
  mcpOAuth: McpOAuthManager;
  mcpServersHost: McpServersHost;
  /** Built after this module, so read when used. */
  secretCards(): SecretCards;
  /** Built after this module, so read when used. */
  mcpConfig(): McpConfig;
  threadLanguage(threadId: string): string | undefined;
  titleElsewhere(threadId: string): string | undefined;
  answerCardNode(threadId: string, messageId: string, text: string): boolean;
  followCard(threadId: string, from: string, to: string): void;
  fullAccessForSource(botId: string, threadId: string): boolean;
  cloudGuestDriven(threadId: string): boolean;
  liveTurnByThread: ReadonlyMap<string, string>;
  broadcast(payload: Record<string, unknown>): void;
  publicOrigins(): ReadonlyArray<string | null | undefined>;
  threadVisible(auth: RequestAuth, threadId: string): boolean;
  engineKind(bot: BotRecord): string;
}

type OpenedThread = { id: string; title: string };

export function createMcpChat(deps: McpChatDeps) {
  const { store, cfg, mcpOAuth, mcpServersHost, threadLanguage, answerCardNode, fullAccessForSource, cloudGuestDriven, liveTurnByThread, broadcast } = deps;
  const mcpRequests = new McpRequestService({
    store, language: threadLanguage,
    apply: async (request, fields) => {
      const bot = store.bot(request.botId);
      const opened = request.forThread === undefined ? undefined : { id: request.forThread, title: store.taskByThread(request.botId, request.forThread)?.title ?? deps.titleElsewhere(request.forThread) ?? "" };
      return bot ? applyMcpChange(mcpServerDeps(bot, request.threadId, opened), request, fields) : { state: "failed", text: "This bot no longer exists." };
    },
    answer: answerCardNode,
    decide: (row) => appendDecision(DATA_DIR, { ...row, botName: store.bot(row.botId)?.name, tool: "mcp_server", source: row.decision === "card-shown" ? "no-grant" : "user" }),
  });

  const mcpSignInCards = createMcpSignInCards({
    store, addedOrOwnServer: mcpServersHost.addedOrOwnServer, mcpOAuth,
    publicOrigins: deps.publicOrigins,
    language: threadLanguage,
    answer: answerCardNode,
    followCard: deps.followCard,
    threadVisible: deps.threadVisible,
    changed: () => broadcast({ kind: "mcp.changed" }),
  });

  async function resolveAndSendMcp(res: ServerResponse, args: { botId: string; threadId: string; requestId: string; behavior: string }, ownerReview: boolean): Promise<boolean> {
    const outcome = await mcpRequests.respond(args, ownerReview);
    if (!outcome) return false;
    json(res, outcome.status, outcome.body);
    return true;
  }

  function mcpServerDeps(bot: BotRecord, threadId: string, openedThread?: OpenedThread): Omit<InternalMcpDeps, "readBody"> {
    const sender = openedThread ? withThreadMcp(bot, openedThread.id) : bot;
    return {
      sender, threadId, ...(openedThread ? { openedThreadTitle: openedThread.title } : {}),
      fullAccess: () => fullAccessForSource(sender.id, threadId),
      guestDriven: () => cloudGuestDriven(threadId),
      canUse: (name) => canUseMcpServer(sender.toolScope, name),
      config: deps.mcpConfig(), cfg: () => cfg,
      authState: (name, url) => mcpOAuth.authState(name, url),
      signOut: async (name, url) => { await mcpOAuth.signOut(name, url); broadcast({ kind: "mcp.changed" }); },
      redeem: (body) => deps.secretCards().redeemMcpServer(body, sender.id, threadId),
      addToBotList: (name) => {
        if (openedThread) return addThreadMcpServer(sender.id, openedThread.id, name);
        const bot = store.bot(sender.id);
        if (bot?.mcpServersOff?.includes(name)) store.patchBot(sender.id, { mcpServersOff: bot.mcpServersOff.filter((off) => off !== name) });
        else if (bot?.mcpServers) store.patchBot(sender.id, { mcpServers: [...new Set([...bot.mcpServers, name])] });
      },
      botAdd: (current, body, audience) => mcpServersHost.botAdd(current, body, sender.id, audience),
      botKeep: (server) => mcpServersHost.botKeep(server, sender.id),
      ownCwd: () => (existsSync(workspaceDir(sender.id)) ? workspaceDir(sender.id) : DATA_DIR),
      decide: (summary, applied) => appendDecision(DATA_DIR, { threadId, botId: sender.id, botName: sender.name, tool: "mcp_server", summary, decision: "auto-approved", source: applied }),
      activity: (label, call) => showMcpActivity(store, { threadId, turnId: liveTurnByThread.get(threadId) }, call, label),
      language: () => threadLanguage(threadId),
      usedBy: (name) => store.bots.filter((bot) => bot.id !== sender.id && !bot.hidden && Object.hasOwn(mcpServersHost.mounted(bot), name) && canUseMcpServer(bot.toolScope, name)).map((bot) => bot.name),
      ownServers: () => mcpServersHost.ownForBot(sender, deps.engineKind(sender)),
      requestApproval: ({ action, name, subtitle, targetHash, fields }) => mcpRequests.propose({ action, name, botId: sender.id, threadId, targetHash, ...(openedThread ? { forThread: openedThread.id } : {}) }, subtitle, fields),
      requestSignIn: (name, server) => mcpSignInCards.request({ bot: sender, threadId }, name, server),
    };
  }

  async function askMcpServersForThread(bot: BotRecord, threadId: string, thread: OpenedThread, names: readonly string[]): Promise<string[]> {
    const deps = mcpServerDeps(bot, threadId, thread);
    const outcomes = [];
    for (const name of names) {
      const outcome = await askMcpServerForThread(deps, name);
      outcomes.push(`${name}: ${"error" in outcome ? outcome.error : outcome.text}`);
    }
    return outcomes;
  }

  function mcpServerResponse() {
    const servers = listMcpServers(cfg.mcpServers).map((server) => {
      if (!("url" in server)) return server;
      const auth = mcpOAuth.authState(server.name, server.url);
      const listed = server.oauth ? { ...server, oauth: { ...server.oauth, redirectUri: mcpOAuthRedirectUri(server.url) } } : server;
      return auth === "none" ? listed : { ...listed, auth };
    }).map(mcpServersHost.listing);
    mcpServersHost.health.checkAll();
    return { servers, own: mcpServersHost.ownRows() };
  }

  return { mcpRequests, mcpSignInCards, mcpServerDeps, resolveAndSendMcp, mcpServerResponse, askMcpServersForThread };
}
