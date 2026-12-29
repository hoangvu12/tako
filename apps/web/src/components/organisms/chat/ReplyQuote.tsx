import { useState, type ComponentProps, type ReactNode } from "react";

import { Reply, TextQuote, X } from "@/icons";

import { IconButton } from "@/components/atoms/IconButton";
import { Pressable } from "@/components/atoms/Pressable";
import { cn } from "@/lib/cn";
import { peerLine } from "@/lib/peer-message";
import { replyAuthor, replySnippet, replyThumbnail } from "@/lib/replies";
import { splitSelectionQuote } from "@/lib/selection-quote";
import { t } from "@/lib/i18n";
import type { Quoted } from "@/state/server-data/quoted-messages";
import type { Message } from "@/state/store";
import { forwardedAndNote } from "../../../../../../packages/shared/forwarded";

function QuoteStrip({ in: place, mark, isTall = false, clear, children, className, ...group }: Omit<ComponentProps<"div">, "in"> & {
  in: "chat" | "message-box";
  mark: ReactNode;
  isTall?: boolean;
  clear?: { label: string; onClear: () => void };
  [hook: `data-${string}`]: string | undefined;
}) {
  return (
    <div {...group} className={cn("flex min-w-0 gap-2 rounded-2xl bg-fill text-label leading-5 text-ink-secondary", isTall ? "items-start" : "items-center", STRIP_ROOM[place], className)}>
      {mark}
      {children}
      {clear && <IconButton label={clear.label} size="tight" onClick={clear.onClear} className="-my-0.5"><X size={14} strokeWidth={1.5} className="text-ink-tertiary" /></IconButton>}
    </div>
  );
}

const STRIP_ROOM = { chat: "py-1 ps-2.5 pe-2", "message-box": "mb-1 py-1.5 ps-3 pe-1.5" } as const;
const ReplyMark = ({ size }: { size: number }) => <Reply size={size} strokeWidth={1.5} aria-hidden="true" className="shrink-0 rtl:-scale-x-100" />;
const excerptOf = (message: Message) => replySnippet(peerLine(message)?.body ?? forwardedAndNote(message));

export function ReplyQuote({ message, fallbackName, isFarBack, onJump }: {
  message: Quoted;
  fallbackName?: string;
  isFarBack: boolean;
  onJump: (message: Message) => void;
}) {
  const [wasFarBack] = useState(isFarBack);
  const width = wasFarBack ? "w-64 max-w-full" : undefined;
  if (message === "coming") return <QuoteStrip in="chat" data-reply-quote="coming" aria-hidden="true" mark={<ReplyMark size={14} />} className={width}>{"\u00a0"}</QuoteStrip>;
  if (message === "failed") return <QuoteStrip in="chat" data-reply-quote="failed" mark={<ReplyMark size={14} />} className={width}><span className="min-w-0 truncate">{t("chat.reply.loadFailed")}</span></QuoteStrip>;
  const name = replyAuthor(message, fallbackName);
  return (
    <QuoteStrip in="chat" data-reply-quote="" mark={null} className={width}>
      <Pressable onClick={() => onJump(message)} className="flex min-w-0 flex-1 items-center gap-2 rounded-xl text-start hover:text-ink" title={t("chat.reply.jump")}>
        <ReplyMark size={14} />
        <ReplyThumbnail message={message} />
        <span className="sr-only">{t("chat.reply.replyingTo", { name })}: </span>
        <span aria-hidden="true" className="shrink-0 font-medium text-ink">{name}</span>
        <span dir="auto" className="min-w-0 flex-1 truncate">{excerptOf(message)}</span>
      </Pressable>
    </QuoteStrip>
  );
}

function ReplyThumbnail({ message }: { message: Message }) {
  const thumbnail = replyThumbnail(message);
  const [failed, setFailed] = useState<string | null>(null);
  if (!thumbnail || failed === thumbnail) return null;
  return <img src={thumbnail} alt="" data-reply-thumbnail="" loading="lazy" draggable={false} onError={() => setFailed(thumbnail)}
    className="-my-0.5 size-6 shrink-0 rounded-md bg-inset object-cover" />;
}

export function ComposerReplyStrip({ message, fallbackName, onClear }: { message: Message; fallbackName?: string; onClear?: () => void }) {
  const who = t("chat.reply.replyingTo", { name: replyAuthor(message, fallbackName) });
  return (
    <QuoteStrip in="message-box" role="group" aria-label={who} title={who} data-composer-reply="" mark={<ReplyMark size={15} />} clear={onClear && { label: t("chat.reply.cancel"), onClear }}>
      <ReplyThumbnail message={message} />
      <span className="sr-only">{who}: </span>
      <span dir="auto" data-reply-excerpt="" className="min-w-0 flex-1 truncate">{excerptOf(message)}</span>
    </QuoteStrip>
  );
}

export function ComposerSelectionQuote({ quote, onClear }: { quote: string; onClear: () => void }) {
  return (
    <QuoteStrip in="message-box" role="group" aria-label={t("chat.selection.quoted")} data-composer-selection-quote="" isTall
      mark={<TextQuote size={15} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 shrink-0" />} clear={{ label: t("chat.selection.remove"), onClear }}>
      <span dir="auto" className="line-clamp-3 min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{quote}</span>
    </QuoteStrip>
  );
}

export function QuotedText({ text, render }: { text: string; render: (rest: string) => ReactNode }) {
  const split = splitSelectionQuote(text);
  if (!split) return <>{render(text)}</>;
  return <><SentSelectionQuote quote={split.quote} />{split.rest && render(split.rest)}</>;
}

export function SentSelectionQuote({ quote }: { quote: string }) {
  return (
    <div data-sent-selection-quote="" className="mb-1.5 flex min-w-0 items-start gap-1.5 rounded-xl bg-[color-mix(in_srgb,currentColor_10%,transparent)] px-2.5 py-1 text-label leading-5 opacity-80">
      <TextQuote size={14} strokeWidth={1.5} aria-hidden="true" className="mt-[3px] shrink-0" />
      <span className="sr-only">{t("chat.selection.quoted")}: </span>
      <span dir="auto" className="line-clamp-4 min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{quote}</span>
    </div>
  );
}
