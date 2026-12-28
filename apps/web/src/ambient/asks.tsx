import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { BareButton } from "@/components/atoms/BareButton";
import { BareField } from "@/components/atoms/BareField";
import { ArrowUp } from "@/icons";
import { finishedSince, isBusy } from "./mood";
import { say, type AmbientLabels } from "./say";
import { isSeenEvent } from "./seen";
import { FADE, FADE_OUT, SETTLE } from "./shared";
import type { AmbientAct, AmbientBot } from "./types";

export function lineOf(bot: AmbientBot, labels: AmbientLabels): string {
  const status = say(labels, bot.status);
  const detail = bot.detail === status ? "" : bot.detail;
  if (isBusy(bot.status)) return detail || status;
  if (bot.status === "error") return bot.line || status;
  if (bot.status !== "needs-you") return "";
  if (bot.question?.title) return bot.question.title;
  return bot.approval?.title && detail ? `${detail}: ${bot.approval.title}` : detail || bot.line;
}

const SENT_MS = 8_000;
const CHEER_MS = 2_600;

const askKey = (bot: AmbientBot) => `${bot.status}:${bot.question?.requestId ?? bot.approval?.requestId ?? bot.waits ?? ""}`;
const settlesAnAsk = ({ kind }: AmbientAct) => kind === "answer" || kind === "allow" || kind === "deny";

export function useAnswers(bots: readonly AmbientBot[], send: (act: AmbientAct) => void) {
  const [sent, setSent] = useState<ReadonlyMap<string, string>>(new Map());
  const [cheering, setCheering] = useState<ReadonlySet<string>>(new Set());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const later = (then: () => void, ms: number) => {
    const timer = setTimeout(() => { timers.current.delete(timer); then(); }, ms);
    timers.current.add(timer);
  };
  useEffect(() => () => { for (const timer of timers.current) clearTimeout(timer); }, []);

  const before = useRef<readonly AmbientBot[] | null>(null);
  useEffect(() => {
    const finished = finishedSince(before.current, bots);
    before.current = bots;
    setSent((was) => {
      const stillAsked = new Map([...was].filter(([id, key]) => bots.some((bot) => bot.id === id && askKey(bot) === key)));
      return stillAsked.size === was.size ? was : stillAsked;
    });
    if (!finished.length) return;
    setCheering((was) => new Set([...was, ...finished]));
    later(() => setCheering((was) => new Set([...was].filter((id) => !finished.includes(id)))), CHEER_MS);
  }, [bots]);

  const markSent = (bot: AmbientBot) => {
    const key = askKey(bot);
    setSent((was) => new Map(was).set(bot.id, key));
    later(() => setSent((was) => (was.get(bot.id) === key ? new Map([...was].filter(([id]) => id !== bot.id)) : was)), SENT_MS);
  };
  return {
    sent,
    poseOf: (bot: AmbientBot, seen: ReadonlySet<string>) => (cheering.has(bot.id) ? "celebrate" : sent.has(bot.id) ? "approving" : isSeenEvent(bot, seen) ? "idle" : undefined),
    act: (bot: AmbientBot, next: AmbientAct) => {
      if (settlesAnAsk(next)) markSent(bot);
      send(next);
    },
  };
}

export function Reveal({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion() === true;
  const height = reduced ? { duration: 0 } : SETTLE;
  return (
    <motion.div
      className="amb-tray-wrap"
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1, transition: { height, opacity: FADE } }}
      exit={{ height: 0, opacity: 0, transition: { height, opacity: FADE_OUT } }}
    >
      {children}
    </motion.div>
  );
}

export function useAnswerField({ id, question }: AmbientBot, isShown = true) {
  const [openFor, setOpenFor] = useState<string | null>(null);
  const isAnswering = openFor === id;
  const isPossible = isShown && question?.custom === true;
  useEffect(() => { if (isAnswering && !isPossible) setOpenFor(null); }, [isAnswering, isPossible]);
  return { isAnswering, setAnswering: (isOpen: boolean) => setOpenFor(isOpen ? id : null) };
}

export interface AskTrayProps {
  bot: AmbientBot;
  labels: AmbientLabels;
  isAnswering: boolean;
  onAnswering: (isAnswering: boolean) => void;
  onAct: (act: AmbientAct) => void;
  onOpen: () => void;
  onPin?: (pinned: boolean) => void;
}

export function AskTray({ bot, labels, isAnswering, onAnswering, onAct, onOpen, onPin }: AskTrayProps) {
  const { question, approval } = bot;
  if (question) {
    const answer = (text: string) => onAct({ kind: "answer", botId: bot.id, threadId: question.threadId, requestId: question.requestId, text });
    const hasChoices = question.choices.length > 0;
    const isTyping = question.custom === true && (isAnswering || !hasChoices);
    return (
      <>
        {hasChoices && (
          <div className="amb-choices" role="group" aria-label={question.title}>
            {question.choices.map((choice) => <BareButton key={choice} className="amb-pill" onClick={() => answer(choice)}>{choice}</BareButton>)}
            {question.custom && !isTyping && <BareButton className="amb-pill amb-pill-ghost" onClick={() => onAnswering(true)}>{say(labels, "answer")}</BareButton>}
          </div>
        )}
        {isTyping && <ReplyField label={say(labels, "answer")} send={say(labels, "send")} takesFocus={isAnswering} onPin={onPin} onCancel={() => onAnswering(false)} onSend={answer} />}
      </>
    );
  }
  if (approval) {
    const decide = (kind: "allow" | "deny") => onAct({ kind, botId: bot.id, threadId: approval.threadId, requestId: approval.requestId });
    return (
      <div className="amb-choices">
        <BareButton className="amb-pill amb-pill-primary" onClick={() => decide("allow")}>{say(labels, "allow")}</BareButton>
        <BareButton className="amb-pill" onClick={() => decide("deny")}>{say(labels, "deny")}</BareButton>
      </div>
    );
  }
  return <div className="amb-choices"><BareButton className="amb-pill amb-pill-primary" onClick={onOpen}>{say(labels, "openShort")}</BareButton></div>;
}

export interface ReplyFieldProps {
  label: string;
  send: string;
  takesFocus?: boolean;
  onPin?: (pinned: boolean) => void;
  onCancel?: () => void;
  onSend: (text: string) => void;
}

export function ReplyField({ label, send, takesFocus = false, onPin, onCancel, onSend }: ReplyFieldProps) {
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (takesFocus) input.current?.focus({ preventScroll: true }); }, [takesFocus]);
  const message = text.trim();
  const isDrafting = focused && message !== "";
  useEffect(() => { onPin?.(isDrafting); }, [isDrafting, onPin]);
  useEffect(() => () => onPin?.(false), [onPin]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!message) return;
    onSend(message);
    setText("");
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !onCancel) return;
    event.stopPropagation();
    onCancel();
  };
  return (
    <form className="amb-reply" onSubmit={submit}>
      <BareField
        ref={input}
        className="amb-reply-input"
        value={text}
        onValueChange={setText}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={onKeyDown}
        aria-label={label}
        placeholder={label}
        maxLength={2000}
        autoComplete="off"
        spellCheck
      />
      <BareButton type="submit" className="amb-send" disabled={!message} aria-label={send}><ArrowUp size={14} strokeWidth={2} aria-hidden /></BareButton>
    </form>
  );
}
