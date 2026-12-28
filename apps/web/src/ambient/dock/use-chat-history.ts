import { useEffect, useMemo, useRef, useState } from "react";
import type { AmbientBot, AmbientBridge, AmbientMessage } from "../types";

export const HISTORY = 60;
const KEPT_MESSAGES = 120;
const EMPTY_CHAT: readonly AmbientMessage[] = [];

export function keepHistory(kept: readonly AmbientMessage[], chat: readonly AmbientMessage[]): readonly AmbientMessage[] {
  const start = kept.findIndex(({ id }) => id === chat[0]?.id);
  if (start < 0) return chat;
  const keptText = new Map(kept.slice(start).map(({ id, text }) => [id, text]));
  const newest = chat.map((message) => {
    const text = keptText.get(message.id) ?? "";
    return text.length > message.text.length ? { ...message, text } : message;
  });
  const isUnchanged = start === 0 && newest.every((message, index) => message === chat[index]);
  return isUnchanged ? chat : [...kept.slice(0, start), ...newest].slice(-KEPT_MESSAGES);
}

export function useChatHistory(bridge: AmbientBridge, shown: AmbientBot | null, onShowId: string | null) {
  const kept = useRef(new Map<string, { chat: readonly AmbientMessage[]; hasMore: boolean }>());
  const bot = useMemo(() => {
    if (!shown) return null;
    const was = kept.current.get(shown.id), told = shown.chat ?? EMPTY_CHAT;
    const chat = keepHistory(was?.chat ?? EMPTY_CHAT, told);
    const hasMore = shown.hasMore ?? (chat.length > told.length && was?.hasMore === true);
    kept.current.set(shown.id, { chat, hasMore });
    return { ...shown, chat, hasMore };
  }, [shown]);

  const [wanted, setWanted] = useState<{ id: string | null; limit: number }>({ id: null, limit: HISTORY });
  useEffect(() => setWanted((was) => (was.id === onShowId ? was : { id: onShowId, limit: HISTORY })), [onShowId]);
  useEffect(() => { bridge.viewing?.(wanted.id ? { botId: wanted.id, limit: wanted.limit } : null); }, [bridge, wanted]);
  const showMore = () => setWanted((was) => (was.id && was.id === bot?.id ? { id: was.id, limit: Math.max(was.limit, bot.chat.length) + HISTORY } : was));
  return { bot, showMore };
}
