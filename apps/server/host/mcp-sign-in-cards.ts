import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";

import type { ConnectorCardData } from "../../../packages/shared/connector-card.ts";
import type { WireMessage as Message } from "../../../packages/shared/wire.ts";
import { mcpSignInCardDescription, mcpSignInCardText } from "../connector-card-text.ts";
import { cardOwner, McpOAuthError, McpSignInError, mcpCallbackOrigin, type McpOAuthManager, type McpSignInBrowser, type McpSignInPhase } from "../mcp-oauth.ts";
import { isRemoteMcpServer, parseStoredMcpServer, type StoredRemoteMcpServer } from "../mcp-registry.ts";
import { isLoopbackHost, isProxied, provesSameOrigin, requestOrigin, type RequestAuth } from "../request-auth.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { runsElsewhere } from "./mcp-config.ts";

interface CardStore {
  messagesFor(threadId: string): readonly Message[];
  appendMessage(threadId: string, message: Omit<Message, "id" | "at">): Message;
  patchMessage(threadId: string, messageId: string, patch: Partial<Message>): unknown;
}

const appLabel = (slug: string): string =>
  slug.split(/[-_]+/).filter(Boolean).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ") || slug;

export interface McpSignInCardDeps {
  store: CardStore;
  addedOrOwnServer(name: string): unknown;
  mcpOAuth: McpOAuthManager;
  publicOrigins(): ReadonlyArray<string | null | undefined>;
  language(threadId: string): string | undefined;
  answer(threadId: string, messageId: string, text: string): boolean;
  followCard(threadId: string, from: string, to: string): void;
  changed(): void;
}

type McpCard = Message & { connector: ConnectorCardData };
type Reply = { status: number; body: Record<string, unknown> };
type Refusal = { status: number; error: string };
type Unreachable = { status: number; reason(language: string | undefined): string };

const NO_CARD: Reply = { status: 404, body: { error: "no such connection request" } };
const ENDED: Partial<Record<McpSignInPhase, ServerLineKey>> = { expired: "server.mcp.signIn.expired", failed: "server.mcp.signIn.failed" };

export const isMcpSignInCard = (message: Message | undefined): message is McpCard =>
  message?.kind === "connector" && message.connector?.source === "mcp";

function cardAt(store: Pick<CardStore, "messagesFor">, owner: string): { threadId: string; card: McpCard } | null {
  if (!owner.startsWith("card:")) return null;
  const rest = owner.slice("card:".length), split = rest.lastIndexOf(":");
  if (split <= 0) return null;
  const threadId = rest.slice(0, split), messageId = rest.slice(split + 1);
  const card = store.messagesFor(threadId).find((message) => message.id === messageId);
  return isMcpSignInCard(card) ? { threadId, card } : null;
}

export function isCardOwnerLive(store: Pick<CardStore, "messagesFor">, owner: string): boolean {
  const at = cardAt(store, owner);
  return Boolean(at && !at.card.connector.dismissed);
}

const signedInText = (name: string, on: boolean) => (on
  ? `Tako app MCP sign-in: the person signed in to ${name}. Its tools are yours from this turn. Continue the task that paused for this sign-in. Do not ask them to sign in again.`
  : `Tako app MCP sign-in: the person signed in to ${name}, but it is off, so its tools aren't yours yet. Call mcp_server with action enable, then continue the task that paused for this sign-in. Do not ask them to sign in again.`);
const signedInUnreachableText = (name: string, reason: string) =>
  `Tako app MCP sign-in: the person signed in to ${name}, but its tools aren't yours: ${reason} Continue the task that paused for this sign-in without them. Do not ask them to sign in again.`;
const notSignedInText = (name: string) => `Tako app MCP sign-in for ${name}: The person didn't sign in. The server stays on but signed out.`;

export function createMcpSignInCards(deps: McpSignInCardDeps) {
  const { store } = deps;
  const find = (threadId: string, id: string): McpCard | null => {
    const message = store.messagesFor(threadId).find((row) => row.id === id);
    return isMcpSignInCard(message) ? message : null;
  };
  const patch = (threadId: string, id: string, connector: Partial<ConnectorCardData>) => {
    const card = find(threadId, id);
    if (card) store.patchMessage(threadId, id, { connector: { ...card.connector, ...connector } });
  };

  function current(name: string): StoredRemoteMcpServer | Unreachable {
    const raw = deps.addedOrOwnServer(name);
    const parsed = raw === undefined ? null : parseStoredMcpServer(name, raw);
    if (!parsed?.ok) return { status: 409, reason: (language) => serverLine(language, "server.mcp.card.gone", { name }) };
    const server = parsed.server;
    if (!isRemoteMcpServer(server)) return { status: 409, reason: () => "Only servers reached by URL can be signed in to." };
    const elsewhere = server.runsOn;
    if (elsewhere) return { status: 409, reason: () => runsElsewhere(elsewhere) };
    return server;
  }

  const signedInTextNow = (name: string) => {
    const server = current(name);
    return "reason" in server ? signedInUnreachableText(name, server.reason(undefined)) : signedInText(name, server.enabled);
  };

  function cancel(name: string, threadId: string, id: string): void {
    try {
      deps.mcpOAuth.cancelFlow(name, cardOwner(threadId, id));
    } catch (error) {
      if (!(error instanceof McpSignInError)) throw error;
    }
  }

  function authorizeRefusal(auth: RequestAuth, label: string, language: string | undefined): string | null {
    return auth.scopes.includes("admin") ? null : serverLine(language, "server.mcp.signIn.adminOnly", { label });
  }

  function browserFor(auth: RequestAuth, req: IncomingMessage, label: string, language: string | undefined): McpSignInBrowser | Refusal {
    if (auth.kind === "loopback" && auth.companionDevice) {
      // A phone paired to this computer reaches it only through the companion, so its browser can never reach a loopback port.
      const origin = mcpCallbackOrigin(null, deps.publicOrigins());
      return origin ? { remote: true, origin } : { status: 409, error: serverLine(language, "server.mcp.signIn.onYourMac", { label }) };
    }
    if (auth.kind !== "session" || (!isProxied(req) && isLoopbackHost(req.headers.host))) return { remote: false };
    return { remote: true, origin: mcpCallbackOrigin(provesSameOrigin(req) ? requestOrigin(req) : null, deps.publicOrigins()) };
  }

  async function authorize(auth: RequestAuth, req: IncomingMessage, threadId: string, card: McpCard): Promise<Reply> {
    const { slug: name, label } = card.connector;
    const language = deps.language(threadId);
    if (card.connector.dismissed) return { status: 409, body: { error: "This sign-in request was set aside. Ask the bot again." } };
    const denied = authorizeRefusal(auth, label, language);
    if (denied) return { status: 409, body: { error: denied } };
    const server = current(name);
    if ("reason" in server) return unreachable(threadId, card, server);
    const browser = browserFor(auth, req, label, language);
    if ("error" in browser) return { status: browser.status, body: { error: browser.error } };
    // Paste-back needs the address bar of the browser that signed in, which only Settings asks for. A browser elsewhere
    // needs this home's https address, and a pre-registered app always comes back to a fixed loopback port.
    if (browser.remote && (!browser.origin || server.oauth)) return { status: 409, body: { error: serverLine(language, "server.mcp.signIn.inSettings") } };
    const owner = cardOwner(threadId, card.id);
    if (browser.remote && deps.mcpOAuth.waiting(name, owner)?.loopback) cancel(name, threadId, card.id);
    let started;
    try {
      started = await deps.mcpOAuth.start(name, server.url, undefined, owner, browser);
    } catch (error) {
      if (error instanceof McpSignInError) return { status: error.status, body: { error: error.message } };
      if (error instanceof McpOAuthError) return { status: 400, body: { error: error.message, code: error.code } };
      return { status: 502, body: { error: error instanceof Error ? error.message : "Sign-in could not start." } };
    }
    // The provider refused to register this home's https address.
    if (started.pasteBack) {
      cancel(name, threadId, card.id);
      return { status: 409, body: { error: serverLine(language, "server.mcp.signIn.inSettings") } };
    }
    if (started.phase !== "waiting" || !started.authorizationUrl) return { status: 409, body: { error: "This sign-in has ended. Start again." } };
    patch(threadId, card.id, { status: "authorizing", error: undefined });
    return { status: 200, body: { url: started.authorizationUrl } };
  }

  function unreachable(threadId: string, card: McpCard, server: Unreachable): Reply {
    const error = server.reason(deps.language(threadId));
    patch(threadId, card.id, { status: "failed", error });
    const said = `Tako app MCP sign-in for ${card.connector.slug}: ${server.reason(undefined)} Nothing was signed in.`;
    if (!find(threadId, card.id)!.connector.resumed && deps.answer(threadId, card.id, said)) patch(threadId, card.id, { resumed: true });
    return { status: server.status, body: { error } };
  }

  function resume(threadId: string, id: string): boolean {
    const card = find(threadId, id);
    if (!card || card.connector.dismissed || card.connector.status !== "connected") return false;
    if (!card.connector.resumed && deps.answer(threadId, id, signedInTextNow(card.connector.slug))) patch(threadId, id, { resumed: true });
    return true;
  }

  function signedIn(threadId: string, id: string): void {
    const card = find(threadId, id);
    if (!card || card.connector.dismissed) return;
    if (card.connector.status !== "connected") {
      patch(threadId, id, { status: "connected", error: undefined });
      deps.changed();
    }
    resume(threadId, id);
  }

  function status(threadId: string, card: McpCard): Reply {
    const name = card.connector.slug;
    const server = current(name);
    const connected = !("reason" in server) && deps.mcpOAuth.authState(name, server.url) === "signed-in";
    if (connected) signedIn(threadId, card.id);
    if (!connected && card.connector.status === "authorizing" && !deps.mcpOAuth.waiting(name, cardOwner(threadId, card.id))) {
      patch(threadId, card.id, { status: "required", error: serverLine(deps.language(threadId), "server.mcp.signIn.expired") });
    }
    const pending = !connected && find(threadId, card.id)?.connector.status === "authorizing";
    return { status: 200, body: { connected, pending, status: connected ? "connected" : pending ? "authorizing" : "required" } };
  }

  function dismiss(threadId: string, card: McpCard): Reply {
    patch(threadId, card.id, { dismissed: true });
    cancel(card.connector.slug, threadId, card.id);
    const now = find(threadId, card.id)!.connector;
    if (now.status !== "connected" && !now.resumed && deps.answer(threadId, card.id, notSignedInText(now.slug))) patch(threadId, card.id, { resumed: true });
    return { status: 200, body: { dismissed: true } };
  }

  return {
    request(at: { bot: { name: string }; threadId: string; from?: Message["from"] }, name: string, server: StoredRemoteMcpServer): { posted: true } | Refusal {
      const replaced: string[] = [];
      for (const old of store.messagesFor(at.threadId)) {
        if (!isMcpSignInCard(old) || old.connector.slug !== name || old.from?.botId !== at.from?.botId) continue;
        if (old.connector.dismissed || old.connector.stopped || old.connector.status === "connected") continue;
        patch(at.threadId, old.id, { dismissed: true, superseded: true });
        cancel(name, at.threadId, old.id);
        replaced.push(old.id);
      }
      const language = deps.language(at.threadId), label = appLabel(name);
      const card = store.appendMessage(at.threadId, {
        role: "bot", kind: "connector", text: mcpSignInCardText(label, language),
        ...(at.from ? { from: at.from } : {}),
        connector: {
          source: "mcp", slug: name, label, status: "required", resumeKey: `mcp-${randomUUID()}`,
          description: mcpSignInCardDescription(at.bot.name, label, new URL(server.url).host, language),
        },
      });
      for (const old of replaced) deps.followCard(at.threadId, old, card.id);
      return { posted: true };
    },

    async route(action: string, method: string, at: { auth: RequestAuth; req: IncomingMessage; threadId: string; message: Message }): Promise<Reply> {
      const card = at.message;
      if (!isMcpSignInCard(card)) return NO_CARD;
      if (action === "authorize" && method === "POST") return authorize(at.auth, at.req, at.threadId, card);
      if (action === "status" && method === "GET") return status(at.threadId, card);
      if (action === "resume" && method === "POST") {
        return resume(at.threadId, card.id) ? { status: 200, body: { resumed: true } } : { status: 409, body: { error: "finish signing in first" } };
      }
      if (action === "dismiss" && method === "POST") return dismiss(at.threadId, card);
      return { status: 405, body: { error: "method not allowed" } };
    },

    settled(name: string, phase: McpSignInPhase, owner: string): void {
      const at = cardAt(store, owner);
      if (!at || at.card.connector.slug !== name || at.card.connector.dismissed) return;
      if (phase === "succeeded") return signedIn(at.threadId, at.card.id);
      if (phase === "waiting" || at.card.connector.status === "connected") return;
      const reason = ENDED[phase];
      patch(at.threadId, at.card.id, { status: "required", error: reason ? serverLine(deps.language(at.threadId), reason) : undefined });
    },

    parkedAnswer(card: ConnectorCardData): string | null {
      if (card.superseded || card.resumed) return null;
      if (card.status === "connected") return signedInTextNow(card.slug);
      return card.dismissed ? notSignedInText(card.slug) : null;
    },
  };
}
