import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowUp } from "../icons";
import { finishedSince, isBusy } from "./mood";
import { say, type AmbientLabels } from "./say";
import { FADE, FADE_OUT, SETTLE } from "./shared";
import type { AmbientAct, AmbientBot } from "./types";

export const SENT_MS = 8_000;
export const CHEER_MS = 2_600;

type LineKind = "busy" | "ask" | "reply" | "error" | "none";

export function rowLine(bot: AmbientBot, labels: AmbientLabels): { text: string; kind: LineKind } {
  const detail = bot.detail && bot.detail !== say(labels, bot.status) ? bot.detail : "";
  if (isBusy(bot.status)) return { text: detail || say(labels, bot.status), kind: "busy" };
  if (bot.status === "needs-you") {
    const text = bot.question?.title || (bot.approval?.title && detail ? `${detail}: ${bot.approval.title}` : detail || bot.line);
    return { text, kind: "ask" };
  }
  if (bot.status === "done") return { text: bot.line, kind: "reply" };
  if (bot.status === "error") return { text: bot.line || say(labels, "error"), kind: "error" };
  return { text: "", kind: "none" };
}

export function useRowMoments(bots: readonly AmbientBot[], bridge: { act(next: AmbientAct): void }) {
  const [sent, setSent] = useState<ReadonlyMap<string, string>>(new Map());
  const [cheering, setCheering] = useState<ReadonlySet<string>>(new Set());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const later = (fn: () => void, ms: number) => {
    const timer = setTimeout(() => { timers.current.delete(timer); fn(); }, ms);
    timers.current.add(timer);
  };
  useEffect(() => () => { for (const timer of timers.current) clearTimeout(timer); }, []);

  const before = useRef<readonly AmbientBot[] | null>(null);
  useEffect(() => {
    const finished = finishedSince(before.current, bots);
    before.current = bots;
    setSent((was) => {
      const next = new Map([...was].filter(([id, key]) => bots.some((bot) => bot.id === id && askKey(bot) === key)));
      return next.size === was.size ? was : next;
    });
    if (!finished.length) return;
    setCheering((was) => new Set([...was, ...finished]));
    later(() => setCheering((was) => new Set([...was].filter((id) => !finished.includes(id)))), CHEER_MS);
  }, [bots]);

  const markSent = (bot: AmbientBot) => {
    const key = askKey(bot);
    setSent((was) => new Map(was).set(bot.id, key));
    later(() => setSent((was) => {
      if (was.get(bot.id) !== key) return was;
      const next = new Map(was);
      next.delete(bot.id);
      return next;
    }), SENT_MS);
  };
  const act = (bot: AmbientBot, next: AmbientAct) => {
    if (next.kind === "answer" || next.kind === "allow" || next.kind === "deny") markSent(bot);
    bridge.act(next);
  };
  return { sent, cheering, act };
}

const askKey = (bot: AmbientBot) => `${bot.status}:${bot.question?.requestId ?? bot.approval?.requestId ?? bot.waits ?? ""}`;

export function Reveal({ children, className }: { children: ReactNode; className: string }) {
  const reduced = useReducedMotion() === true;
  return (
    <motion.div
      className={className}
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1, transition: { height: reduced ? { duration: 0 } : SETTLE, opacity: FADE } }}
      exit={{ height: 0, opacity: 0, transition: { height: reduced ? { duration: 0 } : SETTLE, opacity: FADE_OUT } }}
    >
      {children}
    </motion.div>
  );
}

export function trayFor(
  bot: AmbientBot, labels: AmbientLabels, field: "answer" | null, setField: (next: "answer" | null) => void,
  act: (next: AmbientAct) => void, onOpen: () => void, onPin: (pinned: boolean) => void,
): ReactNode {
  const close = () => setField(null);
  if (bot.status === "needs-you") {
    const { question, approval } = bot;
    if (question) {
      const typing = field === "answer" || (!question.choices.length && question.custom);
      return (
        <>
          {question.choices.length > 0 && (
            <div className="amb-choices" role="group" aria-label={question.title}>
              {question.choices.map((choice) => (
                <button key={choice} type="button" className="amb-pill" onClick={() => act({ kind: "answer", botId: bot.id, threadId: question.threadId, requestId: question.requestId, text: choice })}>{choice}</button>
              ))}
              {question.custom && !typing && <button type="button" className="amb-pill amb-pill-ghost" onClick={() => setField("answer")}>{say(labels, "answer")}</button>}
            </div>
          )}
          {typing && (
            <TextField
              label={say(labels, "answer")}
              send={say(labels, "send")}
              focus={field === "answer"}
              onPin={onPin}
              onCancel={close}
              onSend={(text) => act({ kind: "answer", botId: bot.id, threadId: question.threadId, requestId: question.requestId, text })}
            />
          )}
        </>
      );
    }
    if (approval) {
      return (
        <div className="amb-choices">
          <button type="button" className="amb-pill amb-pill-primary" onClick={() => act({ kind: "allow", botId: bot.id, threadId: approval.threadId, requestId: approval.requestId })}>{say(labels, "allow")}</button>
          <button type="button" className="amb-pill" onClick={() => act({ kind: "deny", botId: bot.id, threadId: approval.threadId, requestId: approval.requestId })}>{say(labels, "deny")}</button>
        </div>
      );
    }
    return <div className="amb-choices"><button type="button" className="amb-pill amb-pill-primary" onClick={onOpen}>{say(labels, "openShort")}</button></div>;
  }
  if (bot.status === "error") return <div className="amb-choices"><button type="button" className="amb-pill" onClick={onOpen}>{say(labels, "openShort")}</button></div>;
  return null;
}

export function TextField({ label, send, focus = true, onPin, onCancel, onSend }: {
  label: string; send: string; focus?: boolean; onPin: (pinned: boolean) => void; onCancel?: () => void; onSend: (text: string) => void;
}) {
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focus) input.current?.focus({ preventScroll: true });
  }, [focus]);
  const drafting = focused && text.trim().length > 0;
  useEffect(() => { onPin(drafting); }, [drafting, onPin]);
  useEffect(() => () => onPin(false), [onPin]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const message = text.trim();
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
      <input
        ref={input}
        className="amb-reply-input"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={onKeyDown}
        aria-label={label}
        placeholder={label}
        maxLength={2000}
        autoComplete="off"
        spellCheck
      />
      <button type="submit" className="amb-send" disabled={!text.trim()} aria-label={send}>
        <ArrowUp size={14} strokeWidth={2} aria-hidden />
      </button>
    </form>
  );
}
