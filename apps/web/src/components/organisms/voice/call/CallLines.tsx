import { useLayoutEffect, useRef, type CSSProperties } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { SIMPLE_USER_BUBBLE } from "@/components/organisms/chat/chat-bubble";
import "./call.css";

export interface CallLine {
  id: string;
  who: "person" | "bot";
  text: string;
  settledChars?: number;
  notHeard?: true;
}

export function CallLines({ lines, bubbleStyle, personSpeaks = false, live = false }: {
  lines: readonly CallLine[];
  bubbleStyle?: CSSProperties;
  personSpeaks?: boolean;
  live?: boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  const atNewest = useRef(true);
  useLayoutEffect(() => {
    const el = list.current;
    if (el && live && atNewest.current) el.scrollTop = el.scrollHeight;
  });
  if (lines.length === 0 && !personSpeaks) return <p className="flex h-14 items-center justify-center text-[12px] leading-4 text-ink-secondary">{t("call.record.empty")}</p>;
  const said = "max-w-[88%] shrink-0 whitespace-pre-wrap [overflow-wrap:anywhere] text-ink";
  const person = live ? cn(said, "self-end rounded-[14px] bg-ink/[0.09] px-3 py-[7px]") : cn(said, "self-end", SIMPLE_USER_BUBBLE, bubbleStyle && "user-bubble-colored antialiased", "py-2 text-[14px]");
  const bot = live ? cn(said, "self-start px-1") : cn(said, "self-start rounded-[18px] bg-ink/[0.08] px-3 py-2");
  const colored = live ? undefined : bubbleStyle;
  return (
    <div ref={list} data-call-turns="" tabIndex={0} aria-live={live ? "polite" : undefined}
      onScroll={({ currentTarget: el }) => { atNewest.current = el.scrollHeight - el.scrollTop - el.clientHeight < 2; }}
      className={cn("call-turns flex flex-col overflow-y-auto text-[14px] leading-5 focus-visible:outline-none", live ? "max-h-[min(332px,calc(100vh-180px))] gap-2 p-3" : "max-h-[222px] gap-2.5 px-3.5 pb-4 pt-3")}>
      {lines.map(({ id, who, text, settledChars = text.length, notHeard }) => (
        <div key={id} dir="auto" data-chat-bubble={who === "person" && !live ? "simple" : undefined} style={who === "person" ? colored : undefined} className={who === "person" ? person : bot}>
          {text.slice(0, settledChars)}{settledChars < text.length && <span className="text-ink-tertiary">{text.slice(settledChars)}</span>}
          {notHeard && <span className="mt-1 block text-[12px] leading-4 text-ink-secondary">{t("call.record.notHeard")}</span>}
        </div>
      ))}
      {personSpeaks && (
        <div data-chat-bubble={live ? undefined : "simple"} style={colored} className={cn(person, "call-dots flex h-9 items-center gap-1")} aria-hidden="true"><i /><i /><i /></div>
      )}
    </div>
  );
}
