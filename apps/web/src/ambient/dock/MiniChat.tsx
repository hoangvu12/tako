import { memo, useEffect, useLayoutEffect, useRef, useState, type UIEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { BareButton } from "@/components/atoms/BareButton";
import { Check, CircleAlert, Square, X } from "@/icons";
import { AskTray, ReplyField, Reveal, lineOf, useAnswerField } from "../asks";
import { isBusy, shortAgo } from "../mood";
import { PENDING_MS, sentSince } from "../on-its-way";
import { say, type AmbientLabels } from "../say";
import { BotMark, FADE, SETTLE } from "../shared";
import type { AmbientAct, AmbientBot, AmbientMessage } from "../types";

export interface ChatScroll {
  top: number;
  isAtEnd: boolean;
}

export interface MiniChatProps {
  bot: AmbientBot;
  labels: AmbientLabels;
  lang: string;
  now: number;
  sent: boolean;
  fresh: boolean;
  maxHeight: number;
  scrolls: Map<string, ChatScroll>;
  onAct: (act: AmbientAct) => void;
  onOpen: () => void;
  onPin: (pinned: boolean) => void;
  onDismiss: () => void;
  onMore: () => void;
}

const EMPTY_CHAT: readonly AmbientMessage[] = [];
const MORE_AT_PX = 48;
const AT_END_PX = 8;

const plain = (text: string) => text.replace(/\s+/g, " ").trim();

export function MiniChat({ bot, labels, lang, now, sent, fresh, maxHeight, scrolls, onAct, onOpen, onPin, onDismiss, onMore }: MiniChatProps) {
  const reduced = useReducedMotion() === true;
  const busy = isBusy(bot.status), isAsking = bot.status === "needs-you" && !sent;
  const { isAnswering, setAnswering } = useAnswerField(bot);
  const chat = bot.chat ?? EMPTY_CHAT, last = chat.at(-1);
  const status = say(labels, sent ? "sent" : bot.status);
  const time = bot.status === "idle" || busy ? "" : shortAgo(bot.at, now, lang, say(labels, "now"));
  const doing = busy ? lineOf(bot, labels) : "";
  const failed = bot.status === "error" && !chat.some((message) => message.text === bot.line) ? bot.line : "";
  const written = bot.streaming ?? "";
  const hasLanded = written !== "" && last?.from === "bot" && plain(last.text).startsWith(plain(written).slice(0, 60));
  const streaming = hasLanded ? "" : written;
  const { copies, add } = useSentCopies(bot.id, chat);
  const arriving = useArriving(bot.id, last, copies.length > 0, streaming !== "");
  const { list, onScroll, followEnd } = useReadingPlace({
    bot, chat, scrolls, onMore, drawn: [last?.id, last?.text, doing, streaming, copies.length].join("\n"),
  });
  const send = (text: string) => {
    followEnd();
    add(text);
    onAct({ kind: "reply", botId: bot.id, threadId: bot.threadId, text });
  };
  const stop = say(labels, "stop", { name: bot.name });

  return (
    <div className="amb-chat" data-status={bot.status} style={{ maxHeight }}>
      <header className="amb-chat-head">
        <BareButton className="amb-chat-mascot" onClick={onOpen} aria-label={say(labels, "open", { name: bot.name })} title={say(labels, "openShort")}>
          <BotMark bot={bot} size={22} animated />
        </BareButton>
        <span className="amb-row-name">{bot.name}</span>
        {status && <span className="amb-chat-status" data-status={bot.status}>{sent && <Check size={11} strokeWidth={2.25} aria-hidden />}{status}</span>}
        {time && <span className="amb-row-time">{time}</span>}
        <span className="amb-chat-tools">
          {busy && (
            <BareButton className="amb-icon" aria-label={stop} title={stop} onClick={() => onAct({ kind: "stop", botId: bot.id, threadId: bot.threadId })}>
              <Square size={10} strokeWidth={2} fill="currentColor" aria-hidden />
            </BareButton>
          )}
          {fresh && (
            <BareButton className="amb-icon" aria-label={`${say(labels, "dismiss")}: ${bot.name}`} title={say(labels, "dismiss")} onClick={onDismiss}>
              <X size={13} strokeWidth={1.75} aria-hidden />
            </BareButton>
          )}
        </span>
      </header>
      {(chat.length > 0 || doing || failed || copies.length > 0 || streaming) && (
        <div ref={list} className="amb-chat-list" role="log" aria-label={bot.name} aria-busy={busy || undefined} tabIndex={0} onScroll={onScroll}>
          {chat.map((message) => <Line key={message.id} from={message.from} text={message.text} enter={arriving === message.id} reduced={reduced} />)}
          {copies.map((copy) => <Line key={copy.id} from="you" text={copy.text} pending enter reduced={reduced} />)}
          {failed && <p className="amb-chat-note" data-kind="error"><CircleAlert size={12} strokeWidth={2} aria-hidden />{failed}</p>}
          {streaming && <p className="amb-bubble-msg" data-from="bot" data-streaming="" dir="auto" aria-live="polite">{streaming}</p>}
          {busy && !streaming && <p className="amb-chat-note amb-typing" data-kind="busy"><span className="amb-dots" aria-hidden><i /><i /><i /></span><span className="amb-row-words">{doing}</span></p>}
        </div>
      )}
      <AnimatePresence initial={false}>
        {isAsking && (
          <Reveal key="ask">
            <div className="amb-tray amb-chat-ask">
              <p className="amb-chat-ask-line" dir="auto">{lineOf(bot, labels)}</p>
              <AskTray bot={bot} labels={labels} isAnswering={isAnswering} onAnswering={setAnswering} onAct={onAct} onOpen={onOpen} onPin={onPin} />
            </div>
          </Reveal>
        )}
      </AnimatePresence>
      <div className="amb-chat-compose">
        <ReplyField key={bot.id} label={say(labels, "replyTo", { name: bot.name })} send={say(labels, "send")} onPin={onPin} onSend={send} />
      </div>
    </div>
  );
}

const Line = memo(function Line({ from, text, enter, pending = false, reduced }: { from: "you" | "bot"; text: string; enter: boolean; pending?: boolean; reduced: boolean }) {
  return (
    <motion.p
      className="amb-bubble-msg"
      data-from={from}
      data-pending={pending ? "" : undefined}
      dir="auto"
      initial={enter ? (reduced ? { opacity: 0 } : { opacity: 0, y: 6 }) : false}
      animate={{ opacity: 1, y: 0, transition: { opacity: FADE, y: SETTLE } }}
    >
      {text}
    </motion.p>
  );
});

interface SentCopy {
  id: string;
  botId: string;
  text: string;
  at: number;
  newestThen: string | undefined;
  ahead: number;
}

const isRecent = ({ at }: SentCopy) => Date.now() - at < PENDING_MS;
const isOnItsWay = (copy: SentCopy, chat: readonly AmbientMessage[]) => sentSince(chat, copy.newestThen) <= copy.ahead;

function useSentCopies(botId: string, chat: readonly AmbientMessage[]) {
  const [all, setAll] = useState<readonly SentCopy[]>([]);
  useEffect(() => {
    if (!all.length) return;
    const left = all.filter((copy) => isRecent(copy) && (copy.botId !== botId || isOnItsWay(copy, chat)));
    if (left.length !== all.length) setAll(left);
    if (!left.length) return;
    const timer = setTimeout(() => setAll((was) => was.filter(isRecent)), PENDING_MS);
    return () => clearTimeout(timer);
  }, [all, botId, chat]);
  const add = (text: string) => {
    const at = Date.now();
    setAll((was) => [...was, { id: `pending-${at}-${was.length}`, botId, text, at, newestThen: chat.at(-1)?.id, ahead: was.filter((copy) => copy.botId === botId).length }]);
  };
  return { copies: all.filter((copy) => copy.botId === botId && isOnItsWay(copy, chat)), add };
}

function useArriving(botId: string, last: AmbientMessage | undefined, hasCopies: boolean, isStreaming: boolean): string | null {
  const before = useRef({ botId, lastId: last?.id, hasCopies: false, isStreaming: false });
  const arriving = useRef<string | null>(null);
  const was = before.current;
  if (was.botId !== botId) arriving.current = null;
  else if (last && was.lastId !== last.id) {
    const wasAlreadyDrawn = last.from === "you" ? was.hasCopies : was.isStreaming;
    if (!wasAlreadyDrawn) arriving.current = last.id;
  }
  useEffect(() => { before.current = { botId, lastId: last?.id, hasCopies, isStreaming }; });
  return arriving.current;
}

function useReadingPlace({ bot, chat, scrolls, onMore, drawn }: { bot: AmbientBot; chat: readonly AmbientMessage[]; scrolls: Map<string, ChatScroll>; onMore: () => void; drawn: string }) {
  const list = useRef<HTMLDivElement>(null);
  const isAtEnd = useRef(true);
  const placedFor = useRef<string | null>(null);
  const first = chat[0]?.id;
  const before = useRef({ first, height: 0 });
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) { placedFor.current = null; return; }
    if (placedFor.current !== bot.id) {
      placedFor.current = bot.id;
      const left = scrolls.get(bot.id);
      isAtEnd.current = !left || left.isAtEnd;
      node.scrollTop = !left || left.isAtEnd ? node.scrollHeight : left.top;
    } else if (isAtEnd.current) node.scrollTop = node.scrollHeight;
    else if (before.current.first !== first && before.current.height) node.scrollTop += node.scrollHeight - before.current.height;
    before.current = { first, height: node.scrollHeight };
  }, [bot.id, first, drawn, scrolls]);
  const askedAbove = useRef<string | undefined>(undefined);
  const onScroll = ({ currentTarget: node }: UIEvent<HTMLElement>) => {
    if (placedFor.current !== bot.id) return;
    isAtEnd.current = node.scrollHeight - node.scrollTop - node.clientHeight < AT_END_PX;
    scrolls.set(bot.id, { top: node.scrollTop, isAtEnd: isAtEnd.current });
    if (node.scrollTop >= MORE_AT_PX || !bot.hasMore || askedAbove.current === first) return;
    askedAbove.current = first;
    onMore();
  };
  return { list, onScroll, followEnd: () => { isAtEnd.current = true; } };
}
