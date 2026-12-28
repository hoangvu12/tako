import { useEffect, useState, type CSSProperties } from "react";
import { AudioLines, ChevronRight, X } from "@/icons";

import { formatCallDuration } from "../../../../../../packages/shared/live-call";
import type { CallTurn } from "../../../../../../packages/shared/voice-call";
import { t } from "@/lib/i18n";
import { reducedMotion } from "@/lib/onboarding";
import { useCallWords } from "@/state/server-data/finished-in-chat";
import type { Shown } from "@/state/server-data/use-read";
import type { Message } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import { CallLines } from "@/components/organisms/voice/call/CallLines";
import "@/components/organisms/voice/call/call.css";

export function CallRecordRow({ message, botName, threadId, bubbleStyle, isArriving = false }: {
  message: Message;
  botName: string;
  threadId: string;
  bubbleStyle?: CSSProperties;
  isArriving?: boolean;
}) {
  const [stage, setStage] = useState<"line" | "opening" | "open" | "closing">("line");
  const [wasOpened, setWasOpened] = useState(false);
  const call = message.call;
  const words = useCallWords(stage === "line" ? undefined : call?.callId, threadId);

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
      <Pressable
        data-testid="call-record"
        data-call-line=""
        data-arrival={isArriving && !wasOpened ? "start" : undefined}
        aria-expanded={false}
        aria-label={t("chat.callRecord.open", { title })}
        title={new Date(call.endedAt).toLocaleString()}
        onClick={() => {
          setWasOpened(true);
          setStage(reducedMotion() ? "open" : "opening");
        }}
        className="mx-auto flex h-[34px] w-fit max-w-[90%] items-center gap-2 rounded-2xl bg-panel pl-3.5 pr-3 text-[13px] leading-[18px] text-ink-secondary transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        {head}
        <ChevronRight size={13} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
      </Pressable>
    );
  }
  const close = () => setStage(reducedMotion() ? "line" : "closing");
  return (
    <div role="group" data-testid="call-record" data-chat-bubble="simple" aria-label={t("chat.callRecord.label", { title, duration })}
      className="chat-bubble-bot mx-auto w-[min(96%,720px)] shrink-0 rounded-[12px] text-ink">
      <div className="relative flex h-10 items-center justify-center gap-2 px-[42px] text-[13px] leading-[18px] text-ink-secondary">
        {head}
        <Pressable aria-label={t("call.trouble.close")} title={t("call.trouble.close")} onClick={close}
          className="absolute right-2.5 top-2 flex size-6 items-center justify-center rounded-full bg-ink/[0.08] text-ink-secondary transition-colors hover:bg-ink/[0.14] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
          <X size={12} />
        </Pressable>
      </div>
      <div className="call-card" data-open={stage === "open" ? "" : undefined} onTransitionEnd={(event) => { if (event.target === event.currentTarget && stage === "closing") setStage("line"); }}>
        <div className="min-h-0 overflow-hidden">
          <div className="h-[222px] border-t-[0.5px] border-ink/10 [&>p]:h-full">
            <CallWords words={words} bubbleStyle={bubbleStyle} />
          </div>
        </div>
      </div>
    </div>
  );
}

function CallWords({ words: { value, failed, askAgain }, bubbleStyle }: { words: Shown<{ turns: CallTurn[] }>; bubbleStyle?: CSSProperties }) {
  if (value) return <CallLines lines={value.turns} bubbleStyle={bubbleStyle} />;
  if (!failed) return <div className="h-full" aria-busy="true" />;
  return (
    <p role="alert" className="flex items-center justify-center gap-2 text-[12px] leading-4 text-ink-secondary">
      {t("voice.call.wordsFailed")}
      <Pressable onClick={() => void askAgain()} className="rounded font-medium text-ink underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">{t("call.trouble.tryAgain")}</Pressable>
    </p>
  );
}
