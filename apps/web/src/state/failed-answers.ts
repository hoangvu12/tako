import { useSyncExternalStore } from "react";

/** Security: never holds what was typed, which may be a key or a password. */
export interface FailedAnswer {
  botId?: string;
  name?: string;
  threadId: string | null;
  messageId: string;
  inInbox: boolean;
}

let failed: readonly FailedAnswer[] = [];
const listeners = new Set<() => void>();
const set = (next: readonly FailedAnswer[]) => { failed = next; for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const read = () => failed;

export const useFailedAnswers = () => useSyncExternalStore(subscribe, read, read);
export const reportFailedAnswer = (answer: FailedAnswer): void => set([...failed.filter((one) => one.messageId !== answer.messageId), answer]);
export const dismissFailedAnswer = (answer: FailedAnswer): void => set(failed.filter((one) => one !== answer));
