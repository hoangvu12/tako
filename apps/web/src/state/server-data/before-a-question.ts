import type { Message } from "@/state/store";
import type { InboxRow } from "../../../../../packages/shared/inbox";
import { snapshotArrays } from "../api";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const MESSAGES_READ = 8;

function saidSinceThePersonWrote(messages: readonly Message[]): Message[] {
  const afterThePerson = messages.slice(messages.findLastIndex(({ role }) => role === "user") + 1);
  return afterThePerson.filter(({ role, kind, text }) => role === "bot" && kind === "text" && text?.trim());
}

const before = ({ threadId, messageId }: InboxRow["origin"]): Read<Message[]> => ({
  path: `/api/threads/${encodeURIComponent(threadId)}/messages?limit=${MESSAGES_READ}&before=${encodeURIComponent(messageId)}`,
  due: { afterMs: Infinity },
  answer: (body) => saidSinceThePersonWrote(snapshotArrays(body as { messages: Message[] }, "messages").messages),
});

export const useSaidBefore = ({ origin }: Pick<InboxRow, "origin">): Shown<Message[]> => useRead(before(origin));

export function useSaidBeforeReadAhead({ tab, origin }: Pick<InboxRow, "tab" | "origin">): void {
  useRead(tab === "needs-you" ? before(origin) : null);
}
