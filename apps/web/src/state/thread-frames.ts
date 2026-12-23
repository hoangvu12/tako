import type { Message } from "./store";

export interface ThreadFrame { type: "messageAdded" | "messagePatched"; threadId: string; message: Message }

const listeners = new Set<(frame: ThreadFrame) => void>();

export function onThreadFrame(listener: (frame: ThreadFrame) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function emitThreadFrame(frame: ThreadFrame): void {
  for (const listener of listeners) listener(frame);
}
