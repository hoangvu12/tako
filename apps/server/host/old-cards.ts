import { CUSTOM_SECRET_TARGET, isCredentialTargetId } from "../../../packages/shared/credential-request.ts";
import type { Store } from "../store.ts";

export interface OldCardsDeps {
  store: Pick<Store, "messagesFor" | "patchMessage">;
  cards: ReadonlyArray<{ threadId: string; id: string }>;
  hasApp(app: string): boolean;
  releaseCardNode(threadId: string, messageId: string, reason: string): void;
}

/** Brings cards an earlier version left open up to date at the start: one that asks for an app or a key Takodachi no
 * longer takes is closed and nothing waits on it, and an app sign-in that was under way can be started again. */
export function settleOldCards({ store, cards, hasApp, releaseCardNode }: OldCardsDeps): void {
  for (const { threadId, id } of cards) {
    const message = store.messagesFor(threadId).find((one) => one.id === id);
    const { connector, secret } = message ?? {};
    if (connector && connector.source !== "mcp") {
      if (!hasApp(connector.slug)) {
        store.patchMessage(threadId, id, { connector: { ...connector, stopped: true } });
        releaseCardNode(threadId, id, `${connector.label} can no longer be connected`);
      } else if (connector.status !== "required") {
        store.patchMessage(threadId, id, { connector: { ...connector, status: "required", error: undefined } });
      }
    } else if (secret && secret.target !== CUSTOM_SECRET_TARGET && !isCredentialTargetId(secret.target)) {
      store.patchMessage(threadId, id, { secret: { ...secret, stopped: true } });
      releaseCardNode(threadId, id, `${secret.label} is no longer used`);
    }
  }
}
