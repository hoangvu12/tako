import type { AmbientMessage } from "./types";

export const PENDING_MS = 15_000;

export function sentSince(chat: readonly AmbientMessage[], messageId: string | undefined): number {
  const after = messageId === undefined ? -1 : chat.findIndex(({ id }) => id === messageId);
  return chat.slice(after + 1).filter(({ from }) => from === "you").length;
}
