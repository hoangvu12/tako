import { isRecord } from "../../packages/shared/json.ts";
import type { TakoColor } from "../../packages/shared/wire.ts";
import type { ChatApps } from "./chat-apps.ts";
import type { BotFolders } from "./pages/bundle.ts";
import { makeCard } from "./cards/index.ts";
import type { Message } from "./store.ts";
import { showUiCard } from "./ui-cards.ts";

export interface AgentCardStore {
  messagesFor(threadId: string): Message[];
  appendMessage(threadId: string, message: Omit<Message, "id" | "at">): Message;
  patchMessage(threadId: string, messageId: string, patch: Partial<Message>): Message | null;
}

export type AgentCardResult =
  /** `masked`: something in the card read as a secret and was stored masked. */
  | { ok: true; messageId: string; masked?: true; version?: number; deleted?: true }
  | { ok: false; status: 400 | 403 | 404 | 409; error: string };


/** The route has already checked that the conversation is the calling bot's own. */
export interface AgentCardArgs {
  store: AgentCardStore;
  bot: { id: string; name: string; color: TakoColor };
  threadId: string;
  input: unknown;
  /** The row a card call wrote: the calling session made it, so it is never offered back to it as unseen. */
  authored?(messageId: string): void;
  apps?: Pick<ChatApps, "createAppCard" | "recordMcpAppCall">;
  /** The bot's own folders, for a page shown from a folder. */
  folders?: BotFolders;
}

async function showCards({ store, threadId, authored }: AgentCardArgs, given: Record<string, unknown>): Promise<AgentCardResult> {
  const made = await makeCard(given);
  if (!made.ok) return { ok: false, status: 400, error: made.error };
  const message = store.appendMessage(threadId, { role: "bot", kind: "widget", text: made.text, cards: made.card });
  authored?.(message.id);
  return { ok: true, messageId: message.id };
}

export type McpAppCardInput = { tool: "mcp_app" } & Record<string, unknown>;
export type ShowCardsInput = { tool: "show_cards" } & Record<string, unknown>;

export function createAgentCard(args: AgentCardArgs & { input: McpAppCardInput | ShowCardsInput }): Promise<AgentCardResult>;
export function createAgentCard(args: AgentCardArgs & { folders: BotFolders }): AgentCardResult | Promise<AgentCardResult>;
export function createAgentCard(args: AgentCardArgs): AgentCardResult;
export function createAgentCard(args: AgentCardArgs): AgentCardResult | Promise<AgentCardResult> {
  const { store, bot, threadId, input } = args;
  if (!isRecord(input)) return { ok: false, status: 400, error: "Send an object that names its tool." };
  if (input.tool === "mcp_app") {
    if (!args.apps?.recordMcpAppCall) return Promise.resolve({ ok: false, status: 400, error: "MCP apps are not available on this computer." });
    return args.apps.recordMcpAppCall({ bot, threadId, input, ...(args.authored ? { authored: args.authored } : {}) });
  }
  if (input.tool === "show_html" || input.tool === "update_html") {
    if (!args.apps) return { ok: false, status: 400, error: "Pages are not available on this computer." };
    return args.apps.createAppCard({ bot, threadId, input, ...(args.authored ? { authored: args.authored } : {}), ...(args.folders ? { folders: args.folders } : {}) });
  }
  if (input.tool === "show_cards") {
    const { tool: _, ...given } = input;
    return showCards(args, given);
  }
  if (input.tool === "show_ui") return showUiCard({ store, threadId, input, ...(args.authored ? { authored: args.authored } : {}) });
  return { ok: false, status: 400, error: "tool: must be show_ui, show_html or show_cards." };
}

/** A cancelled queued answer never reached the bot, so its card is live again. */
export function reopenCancelledPress(store: Pick<AgentCardStore, "messagesFor" | "patchMessage">, threadId: string, queueId: string): void {
  for (const message of store.messagesFor(threadId)) {
    if (message.ui?.settled?.queueId !== queueId) continue;
    const { settled: _settled, ...live } = message.ui;
    store.patchMessage(threadId, message.id, { ui: live });
  }
}
