import type { Store } from "../store.ts";

export function reopenInterruptedSignIns(store: Pick<Store, "messagesFor" | "patchMessage">, cards: ReadonlyArray<{ threadId: string; id: string }>): void {
  for (const { threadId, id } of cards) {
    const connector = store.messagesFor(threadId).find((one) => one.id === id)?.connector;
    if (connector && connector.source !== "mcp" && connector.status !== "required") store.patchMessage(threadId, id, { connector: { ...connector, status: "required", error: undefined } });
  }
}
