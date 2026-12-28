import { useEffect, useEffectEvent, useState } from "react";

import { ApiError, snapshotArrays } from "../api";
import type { Message } from "../store";
import type { Read } from "./read";
import { useRead } from "./use-read";

const RETRY_MS = 5_000;

type Found = Message | "gone";

const statusOf = (error: Error | null) => (error instanceof ApiError ? error.status : undefined);

function mayPass(error: Error): boolean {
  const status = statusOf(error);
  return !status || status >= 500 || status === 408 || status === 429;
}

const messageBy = (threadId: string, messageId: string): Read<Found> => ({
  path: `/api/threads/${encodeURIComponent(threadId)}/messages?around=${encodeURIComponent(messageId)}&limit=1`,
  due: { afterMs: Infinity },
  answer: (body) => snapshotArrays(body as { messages: Message[] }, "messages").messages.find(({ id }) => id === messageId) ?? "gone",
});

export function useMessage(threadId: string, messageId: string | undefined, loaded: Message | undefined): { message: Found | "failed" | undefined; isComing: boolean; readAgain(): void } {
  const read = messageId && !loaded ? messageBy(threadId, messageId) : null;
  const { value, whyFailed, askAgain } = useRead(read);
  const [pathShownAsFailed, setPathShownAsFailed] = useState<string>();
  if (read && whyFailed && pathShownAsFailed !== read.path) setPathShownAsFailed(read.path);

  const retry = useEffectEvent(() => void askAgain());
  useEffect(() => {
    if (!whyFailed || !mayPass(whyFailed)) return;
    const timer = setTimeout(retry, RETRY_MS);
    return () => clearTimeout(timer);
  }, [whyFailed]);

  const unread = statusOf(whyFailed) === 404 ? "gone" : read && pathShownAsFailed === read.path ? "failed" : undefined;
  return {
    message: loaded ?? value ?? unread,
    isComing: read !== null && value === null && (whyFailed === null || mayPass(whyFailed)),
    readAgain: () => {
      void askAgain();
      setPathShownAsFailed(undefined);
    },
  };
}

export type Quoted = Message | "coming" | "failed";

export function useQuotedMessage(threadId: string, replyToId: string | undefined, loaded: Message | undefined): Quoted | undefined {
  const { message, isComing } = useMessage(threadId, replyToId, loaded);
  if (message === "gone") return undefined;
  return message ?? (isComing ? "coming" : undefined);
}
