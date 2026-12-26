import { useLayoutEffect, useRef, type CSSProperties } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { SIMPLE_USER_BUBBLE } from "../../chat-bubble";
import "./call.css";

export interface CallLine {
  id: string;
  who: "person" | "bot";
  text: string;
  settledChars?: number;
}

export function CallLines({ lines, bubbleStyle, personSpeaks = false, staysAtNewest = false }: {
  lines: readonly CallLine[];
  bubbleStyle?: CSSProperties;
  personSpeaks?: boolean;
  staysAtNewest?: boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  const atNewest = useRef(true);
  useLayoutEffect(() => {
    const el = list.current;
    if (el && staysAtNewest && atNewest.current) el.scrollTop = el.scrollHeight;
  });
  if (lines.length === 0 && !personSpeaks) return <p className="flex h-14 items-center justify-center text-[12px] leading-4 text-ink-secondary">{t("call.record.empty")}</p>;
  const person = cn("max-w-[88%] shrink-0 self-end whitespace-pre-wrap [overflow-wrap:anywhere] text-ink", SIMPLE_USER_BUBBLE, bubbleStyle && "user-bubble-colored antialiased", "py-2 text-[14px]");
  return (
    <div ref={list} data-call-turns="" tabIndex={0} aria-live={staysAtNewest ? "polite" : undefined}
      onScroll={({ currentTarget: el }) => { atNewest.current = el.scrollHeight - el.scrollTop - el.clientHeight < 2; }}
      className="call-card-turns flex max-h-[222px] flex-col gap-2.5 overflow-y-auto px-3.5 pb-4 pt-3 text-[14px] leading-5 focus-visible:outline-none">
      {lines.map(({ id, who, text, settledChars = text.length }) => (
        <div key={id} dir="auto" data-chat-bubble={who === "person" ? "simple" : undefined} style={who === "person" ? bubbleStyle : undefined}
          className={who === "person" ? person : "max-w-[88%] shrink-0 self-start whitespace-pre-wrap rounded-[18px] bg-ink/[0.08] px-3 py-2 [overflow-wrap:anywhere]"}>
          {text.slice(0, settledChars)}{settledChars < text.length && <span className="opacity-60">{text.slice(settledChars)}</span>}
        </div>
      ))}
      {personSpeaks && (
        <div data-chat-bubble="simple" style={bubbleStyle} className={cn(person, "call-dots flex h-9 items-center gap-1")} aria-hidden="true"><i /><i /><i /></div>
      )}
    </div>
  );
}
