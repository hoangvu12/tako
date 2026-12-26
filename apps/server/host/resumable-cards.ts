import type { OptionCardData } from "../../../packages/shared/wire.ts";
import type { Store } from "../store.ts";

function decision(card: OptionCardData | undefined): { kind: string; request: { result?: unknown; resumed?: boolean } } | null {
  if (card?.teamSetupRequest) return { kind: "team setup decision", request: card.teamSetupRequest };
  if (card?.mcpRequest) return { kind: "MCP server decision", request: card.mcpRequest };
  return null;
}

export function closedByStop(card: OptionCardData | undefined): OptionCardData | null {
  if (!card || !decision(card) || card.answered || card.dismissed || card.expired) return null;
  return { ...card, answered: "unavailable", dismissed: true };
}

export function resumableCards(store: Pick<Store, "activePath">, threadId: string, since: number): Array<{ id: string; waits: string }> {
  const open: Array<{ id: string; waits: string }> = [];
  const path = store.activePath(threadId).filter((message) => message.at >= since);
  for (const message of path) {
    const card = message.card;
    const waited = decision(card);
    if (card && waited && !waited.request.resumed && (waited.request.result || (!card.answered && !card.dismissed && !card.expired))) {
      open.push({ id: message.id, waits: `${waited.kind}: ${card.title}` });
      continue;
    }
    const connector = message.connector;
    if (connector && !connector.resumed && !connector.superseded && !connector.stopped && (!connector.dismissed || connector.source === "mcp")) {
      open.push({ id: message.id, waits: `connect ${connector.label}` });
      continue;
    }
    const secret = message.secret;
    if (secret && !secret.resumed && !secret.superseded && !secret.stopped) {
      open.push({ id: message.id, waits: `provide ${secret.label}` });
      continue;
    }
    const signIn = message.signIn;
    if (signIn && !signIn.resumed && !signIn.superseded && !signIn.answeredInChat && !signIn.stopped) {
      open.push({ id: message.id, waits: `sign in to ${signIn.site}` });
    }
  }
  return open;
}

export function anyCardLive(store: Pick<Store, "messagesFor">, threadId: string, ids: readonly string[]): boolean {
  const open = new Set(resumableCards({ activePath: (id) => store.messagesFor(id) as ReturnType<Store["activePath"]> }, threadId, 0).map((card) => card.id));
  return ids.some((id) => open.has(id));
}
