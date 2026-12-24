import { CUSTOM_SECRET_TARGET, isCredentialTargetId } from "../../../packages/shared/credential-request.ts";
import { REPLACED_BY_EMAIL } from "../../../packages/shared/connected-apps.ts";
import type { Message, Store } from "../store.ts";

interface OldCardsDeps {
  store: Pick<Store, "messagesFor" | "patchMessage">;
  cards: ReadonlyArray<{ threadId: string; id: string }>;
  hasApp(app: string): boolean;
  releaseCardNode(threadId: string, messageId: string, reason: string): void;
}

type Card = OldCardsDeps["cards"][number];

function closeNoLongerOffered({ store, releaseCardNode }: OldCardsDeps, { threadId, id }: Card, closed: Partial<Message>, reason: string): void {
  store.patchMessage(threadId, id, closed);
  releaseCardNode(threadId, id, reason);
}

export function settleOldCards(deps: OldCardsDeps): void {
  for (const card of deps.cards) {
    const { connector, secret } = deps.store.messagesFor(card.threadId).find((one) => one.id === card.id) ?? {};
    if (connector && connector.source !== "mcp") {
      if (REPLACED_BY_EMAIL.has(connector.slug) || !deps.hasApp(connector.slug)) closeNoLongerOffered(deps, card, { connector: { ...connector, stopped: true } }, `${connector.label} can no longer be connected`);
      else if (connector.status !== "required") deps.store.patchMessage(card.threadId, card.id, { connector: { ...connector, status: "required", error: undefined } });
    } else if (secret && secret.target !== CUSTOM_SECRET_TARGET && !isCredentialTargetId(secret.target)) {
      closeNoLongerOffered(deps, card, { secret: { ...secret, stopped: true } }, `${secret.label} is no longer used`);
    }
  }
}
