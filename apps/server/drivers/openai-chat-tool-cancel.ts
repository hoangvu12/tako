export const TOOL_INTERRUPTED = "Tool interrupted; an operation already dispatched may have taken effect. Verify its state before retrying.";

export type ActiveChatTurn = {
  abort: AbortController;
  turnId: string;
  done: Promise<void>;
  ending: boolean;
  replySent: boolean;
  toolAborts: Map<string, AbortController>;
};

export async function interruptChatTurn(active: Map<string, ActiveChatTurn>, threadId: string, turnId?: string, replySent = false): Promise<void> {
  const turn = active.get(threadId);
  if (!turn || (turnId && turn.turnId !== turnId)) return;
  turn.replySent = replySent && (turn.replySent || !turn.abort.signal.aborted);
  turn.abort.abort();
  await turn.done;
}

export function cancelChatTool(active: Map<string, ActiveChatTurn>, threadId: string, itemId: string, turnId?: string): "cancelled" | "not-running" {
  const turn = active.get(threadId);
  if (!turn || turn.ending || turn.abort.signal.aborted || (turnId && turn.turnId !== turnId)) return "not-running";
  const call = turn.toolAborts.get(itemId);
  if (!call || call.signal.aborted) return "not-running";
  call.abort();
  return "cancelled";
}
