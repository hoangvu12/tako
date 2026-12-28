import { useMemo, useState } from "react";
import { useTypingHold } from "@/hooks/use-typing-hold";
import { useStopPress } from "@/lib/stop-turn";
import { settledUnderYes, transcriptLookups } from "@/lib/transcript-derivations";
import { sentTurn } from "@/state/sent-turn";
import { visibleMessages, type Bot } from "@/state/store";
import { withoutLateRows } from "./late-rows";

export function useChatMessages(bot: Bot) {
  const { messages: allMessages, activeLeafId } = bot;
  const visible = useMemo(() => visibleMessages({ messages: allMessages, activeLeafId }), [allMessages, activeLeafId]);
  const press = useStopPress(bot.threadId);
  const [seenAtStop, setSeenAtStop] = useState<{ at: number; ids: ReadonlySet<string> } | null>(null);
  const isOfThisStop = press?.at === seenAtStop?.at;
  const onScreen = isOfThisStop ? seenAtStop : press ? { at: press.at, ids: new Set(visible.map((message) => message.id)) } : null;
  if (!isOfThisStop) setSeenAtStop(onScreen);
  const stopCut = Boolean(press) && !((sentTurn(bot.threadId)?.at ?? 0) > press!.at);
  const shown = useMemo(() => withoutLateRows(visible, press, onScreen?.ids), [visible, press, onScreen]);
  const hold = useTypingHold(`${bot.id}:${bot.threadId ?? ""}`, shown, bot.id, Boolean(bot.busy));
  const branch = stopCut ? shown : hold.rows;
  const messages = useMemo(() => settledUnderYes(branch), [branch]);
  const lookups = useMemo(() => transcriptLookups(allMessages, messages), [allMessages, messages]);
  return { messages, lookups, stopCut, typing: hold.typing, hasMore: Boolean(bot.hasMore) && !allMessages.some((message) => message.compaction?.cleared) };
}
