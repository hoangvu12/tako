import { useSyncExternalStore } from "react";

import { valueStore } from "./value-store";

/** Security: never holds what was typed, which may be a key or a password. */
export interface FailedAnswer {
  botId?: string;
  name?: string;
  threadId: string | null;
  messageId: string;
  inInbox: boolean;
}

const failed = valueStore<readonly FailedAnswer[]>([]);

export const useFailedAnswers = () => useSyncExternalStore(failed.subscribe, failed.get, failed.get);
export const reportFailedAnswer = (answer: FailedAnswer): void => failed.set([...failed.get().filter((one) => one.messageId !== answer.messageId), answer]);
export const dismissFailedAnswer = (answer: FailedAnswer): void => failed.set(failed.get().filter((one) => one !== answer));
