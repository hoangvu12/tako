import { useEffect, useState, type CSSProperties } from "react";
import { AudioLines, ChevronRight, X } from "../icons";

import { formatCallDuration } from "../../../../packages/shared/live-call";
import type { CallTurn } from "../../../../packages/shared/voice-call";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { reducedMotion } from "@/lib/onboarding";
import { api, type Message } from "@/state/store";
import { SIMPLE_USER_BUBBLE } from "./chat-bubble";
import "./voice/call/call.css";

type Words = "loading" | "failed" | readonly CallTurn[];

export function CallRecordRow({ message, botName, threadId, bubbleStyle }: {
  message: Message;
  botName: string;
  threadId: string;
  bubbleStyle?: CSSProperties;
}) {
  const [stage, setStage] = useState<"line" | "opening" | "open" | "closing">("line");
  const [words, setWords] = useState<Words>("loading");
  const call = message.call;
  const callId = call?.callId;
  const wanted = stage !== "line" && words === "loading";

  useEffect(() => {
    if (!wanted || !callId) return;
    let current = true;
    api<{ turns: CallTurn[] }>(`/api/voice/call/${encodeURIComponent(callId)}/words?threadId=${encodeURIComponent(threadId)}`)
      .then(({ turns }) => { if (current) setWords(turns); }, () => { if (current) setWords("failed"); });
    return () => { current = false; };
  }, [wanted, callId, threadId]);

  useEffect(() => {
    if (stage !== "opening") return;
    const frame = requestAnimationFrame(() => setStage("open"));
    return () => cancelAnimationFrame(frame);
  }, [stage]);

  if (!call) return null;
  const title = call.title?.trim() || t("chat.callRecord.title", { name: botName });
  const duration = formatCallDuration(call.seconds);
  const head = (
    <>
      <AudioLines size={14} aria-hidden="true" className="shrink-0 text-accent-text" />
      <span className="min-w-0 truncate font-medium text-ink">{title}</span>
      <span className="shrink-0 tabular-nums">{`· ${duration}`}</span>
    </>
  );
  if (stage === "line") {
    return (
      <button
        type="button"
        data-testid="call-record"
        aria-expanded={false}
        aria-label={t("chat.callRecord.open", { title })}
        title={new Date(call.endedAt).toLocaleString()}
        onClick={() => setStage(reducedMotion() ? "open" : "opening")}
        className="mx-auto flex h-[34px] w-fit max-w-[90%] items-center gap-2 rounded-2xl bg-panel pl-3.5 pr-3 text-[13px] leading-[18px] text-ink-secondary transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        {head}
        <ChevronRight size={13} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
      </button>
    );
  }
  const close = () => setStage(reducedMotion() ? "line" : "closing");
  return (
    <div role="group" data-testid="call-record" data-chat-bubble="simple" aria-label={t("chat.callRecord.label", { title, duration })}
      className="chat-bubble-bot mx-auto w-[min(96%,720px)] shrink-0 rounded-[12px] text-ink">
      <div className="relative flex h-10 items-center justify-center gap-2 px-[42px] text-[13px] leading-[18px] text-ink-secondary">
        {head}
        <button type="button" aria-label={t("call.trouble.close")} title={t("call.trouble.close")} onClick={close}
          className="absolute right-2.5 top-2 flex size-6 items-center justify-center rounded-full bg-ink/[0.08] text-ink-secondary transition-colors hover:bg-ink/[0.14] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
          <X size={12} />
        </button>
      </div>
      <div className="call-card" data-open={stage === "open" ? "" : undefined} onTransitionEnd={(event) => { if (event.target === event.currentTarget && stage === "closing") setStage("line"); }}>
        <div className="min-h-0 overflow-hidden">
          <div className="border-t-[0.5px] border-ink/10">
            <CallWords words={words} bubbleStyle={bubbleStyle} onRetry={() => setWords("loading")} />
          </div>
        </div>
      </div>
    </div>
  );
}

function CallWords({ words, bubbleStyle, onRetry }: { words: Words; bubbleStyle?: CSSProperties; onRetry: () => void }) {
  if (words === "loading") return <div className="h-14" aria-busy="true" />;
  if (words === "failed") {
    return (
      <p role="alert" className="flex h-14 items-center justify-center gap-2 text-[12px] leading-4 text-ink-secondary">
        {t("voice.call.wordsFailed")}
        <button type="button" onClick={onRetry} className="rounded font-medium text-ink underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">{t("call.trouble.tryAgain")}</button>
      </p>
    );
  }
  if (words.length === 0) return <p className="flex h-14 items-center justify-center text-[12px] leading-4 text-ink-secondary">{t("call.record.empty")}</p>;
  return (
    <div data-call-turns="" tabIndex={0} className="call-card-turns flex max-h-[222px] flex-col gap-2.5 overflow-y-auto px-3.5 pb-4 pt-3 text-[14px] leading-5 focus-visible:outline-none">
      {words.map((turn) => turn.who === "person"
        ? <div key={turn.id} dir="auto" data-chat-bubble="simple" style={bubbleStyle} className={cn("max-w-[88%] shrink-0 self-end whitespace-pre-wrap [overflow-wrap:anywhere] text-ink", SIMPLE_USER_BUBBLE, bubbleStyle && "user-bubble-colored antialiased", "py-2 text-[14px]")}>{turn.text}</div>
        : <div key={turn.id} dir="auto" className="max-w-[88%] shrink-0 self-start whitespace-pre-wrap rounded-[18px] bg-ink/[0.08] px-3 py-2 [overflow-wrap:anywhere]">{turn.text}</div>)}
    </div>
  );
}
