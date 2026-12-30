import { isBotTextRow } from "@/components/organisms/chat/chat-bubble";
import type { PageFrame } from "@/lib/live-events";
import { noteReplyMissed } from "./live-reply";
import type { AppState, Bot } from "./store";

export function noteMissedReplies({ bots, source, selectedId }: AppState, copy: readonly Bot[], cameLive: readonly PageFrame[]): void {
  const held = bots.find((bot) => bot.id === selectedId);
  const sent = copy.find((bot) => bot.id === selectedId);
  if (source !== "fresh" || !held || held.transcriptLoaded === false || !sent?.busy || sent.threadId !== held.threadId) return;
  const known = new Set(held.messages.map((message) => message.id));
  for (const frame of cameLive) if (frame.kind === "message") known.add(frame.message.id);
  const missed = (sent.messages ?? []).filter((message) => !known.has(message.id));
  const replies = missed.filter((message) => isBotTextRow(message, selectedId));
  if (missed.findLastIndex((message) => message.role === "user") > missed.indexOf(replies[0]!)) return;
  for (const { id } of replies) noteReplyMissed(id);
}
