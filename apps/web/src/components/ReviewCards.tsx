import { useState, useSyncExternalStore } from "react";
import { Check, Clock, CreditCard, ExternalLink, Image as ImageIcon, MapPin, Store, TriangleAlert, X } from "../icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { openExternalLink } from "@/lib/app-links";
import type { Message, OptionCardData } from "@/state/store";
import type { EmailEdits, EmailReview } from "../../../../packages/shared/email-review";
import type { MessageEdits, MessageReview } from "../../../../packages/shared/message-review";
import type { PurchaseSummary } from "../../../../packages/shared/purchase";
import type { ProductsCard } from "../../../../packages/shared/products";
import { formatAppBytes } from "./app/AppChrome";
import { AskDetail } from "./AskCard";

const FIELD = "w-full min-w-0 rounded-[10px] bg-(--card-fill) px-2.5 py-1.5 text-[14px] leading-5 text-ink placeholder:text-ink-tertiary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus";
const ADDRESS = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/u;

export interface EmailDraft { to: string; cc: string; bcc: string; subject: string; body: string }

export const draftKey = (requestId: string, card: OptionCardData | undefined): string => (card?.revision ? `${requestId}:${card.revision}` : requestId);

const drafts = new Map<string, EmailDraft>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The email card's open edit, shared by its body and its buttons; null while it is not being edited. */
export function useEmailDraft(requestId: string): [EmailDraft | null, (next: EmailDraft | null) => void] {
  const read = () => drafts.get(requestId) ?? null;
  const draft = useSyncExternalStore(subscribe, read, read);
  const set = (next: EmailDraft | null) => {
    if (next) drafts.set(requestId, next);
    else drafts.delete(requestId);
    for (const listener of listeners) listener();
  };
  return [draft, set];
}

const listOf = (addresses: readonly string[] | undefined) => (addresses ?? []).join(", ");

export const draftOf = (email: EmailReview): EmailDraft => ({ to: listOf(email.to), cc: listOf(email.cc), bcc: listOf(email.bcc), subject: email.subject, body: email.body });

/** The edits a draft makes, or null when an address does not read as one or the text is empty. */
export function draftEdits(email: EmailReview, draft: EmailDraft): EmailEdits | null {
  const [to, cc, bcc] = [draft.to, draft.cc, draft.bcc].map((line) => line.split(/[,;]/u).map((part) => part.trim()).filter(Boolean)) as [string[], string[], string[]];
  const noTo = email.reply || (!to.length && !email.to.length);
  if (!draft.body.trim() || (!noTo && !to.length) || ![...(noTo ? [] : to), ...cc, ...bcc].every((address) => ADDRESS.test(address))) return null;
  if (!email.reply && !to.length && !cc.length && !bcc.length) return null;
  return {
    ...(noTo ? {} : { to }),
    ...(email.cc?.length ? { cc } : {}),
    ...(email.bcc?.length ? { bcc } : {}),
    ...(email.reply ? {} : { subject: draft.subject }),
    body: draft.body,
  };
}

export const messageDraftOf = (message: MessageReview): EmailDraft => ({ to: message.to, cc: "", bcc: "", subject: "", body: message.text });

/** The edit a message draft makes, or null when its text is empty. */
export const messageDraftEdits = (draft: EmailDraft): MessageEdits | null => draft.body.trim() ? { text: draft.body } : null;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 gap-3 text-[13px] leading-5">
      <span className="w-16 shrink-0 text-ink-tertiary">{label}</span>
      <span dir="auto" className="min-w-0 flex-1 break-words text-ink">{children}</span>
    </div>
  );
}

function EditRow({ label, dir, value, onChange }: { label: string; dir: "ltr" | "auto"; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex min-w-0 items-center gap-3 text-[13px] leading-5">
      <span className="w-16 shrink-0 text-ink-tertiary">{label}</span>
      <input aria-label={label} dir={dir} value={value} onChange={(event) => onChange(event.target.value)} className={FIELD} />
    </label>
  );
}

export function EmailReviewView({ email, editKey }: { email: EmailReview; editKey?: string }) {
  const [draft, setDraft] = useEmailDraft(editKey ?? "");
  const editing = editKey ? draft : null;
  const line = (name: "to" | "cc" | "bcc", edits: boolean) => {
    const label = t(`emailReview.${name}`);
    if (editing && edits) return <EditRow label={label} dir="ltr" value={editing[name]} onChange={(value) => setDraft({ ...editing, [name]: value })} />;
    return email[name]?.length ? <Row label={label}>{listOf(email[name])}</Row> : null;
  };
  return (
    <div data-email-review="" className="space-y-1.5 rounded-[14px] bg-(--card-code-fill) px-3.5 py-3">
      {email.from && <Row label={t("emailReview.from")}>{email.from}</Row>}
      {email.inReplyTo && <Row label={t("emailReview.inReplyTo")}>{email.inReplyTo}</Row>}
      {email.reply && !email.to.length ? <Row label={t("emailReview.to")}>{t(email.toEveryone ? "emailReview.everyoneThere" : "emailReview.itsSender")}</Row> : line("to", !email.reply)}
      {line("cc", Boolean(email.cc?.length))}
      {line("bcc", Boolean(email.bcc?.length))}
      {editing && !email.reply
        ? <EditRow label={t("emailReview.subject")} dir="auto" value={editing.subject} onChange={(subject) => setDraft({ ...editing, subject })} />
        : email.subject && <Row label={t("emailReview.subject")}><span className="font-medium">{email.subject}</span></Row>}
      {editing
        ? <textarea aria-label={t("emailReview.body")} dir="auto" rows={8} value={editing.body} onChange={(event) => setDraft({ ...editing, body: event.target.value })} className={cn(FIELD, "max-h-72 resize-y")} />
        : <p dir="auto" tabIndex={0} aria-label={t("emailReview.body")} className="max-h-96 overflow-auto whitespace-pre-wrap break-words pt-1.5 text-[14px] leading-[21px] text-ink">{email.body}</p>}
      {email.files?.length ? (
        <Row label={t("emailReview.files")}>
          {email.files.map((file, index) => (
            <span key={index} className="block">{file.name}{file.size !== undefined && <span className="tabular-nums text-ink-tertiary"> · {formatAppBytes(file.size)}</span>}</span>
          ))}
        </Row>
      ) : null}
    </div>
  );
}

export function EmailProblemLine({ problem }: { problem: NonNullable<OptionCardData["emailProblem"]> }) {
  return (
    <p role="alert" className="flex items-start gap-1.5 text-[13px] leading-[18px] text-warning">
      <TriangleAlert size={13} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span className="min-w-0 break-words">{problem.kind === "failed" ? t("emailReview.refused", { reason: problem.reason }) : t(problem.kind === "gone" ? "emailReview.fileGone" : "emailReview.changed", { what: problem.what })}</span>
    </p>
  );
}

export function MessageReviewView({ message, requestId, editable }: { message: MessageReview; requestId?: string; editable?: boolean }) {
  const [draft, setDraft] = useEmailDraft(requestId ?? "");
  const editing = editable && draft;
  return (
    <div data-message-review="" className="space-y-1.5 rounded-[14px] bg-(--card-code-fill) px-3.5 py-3">
      {message.from && <Row label={t("emailReview.from")}>{message.from}</Row>}
      {message.to ? <Row label={t("messageReview.to")}>{message.to}</Row> : <Row label={t("messageReview.on")}>{message.app}</Row>}
      {message.subject && <Row label={t("emailReview.subject")}>{message.subject}</Row>}
      {message.reply && <p className="text-[13px] leading-5 text-ink-tertiary">{t("messageReview.reply")}</p>}
      {editing ? (
        <textarea aria-label={t("messageReview.text")} dir="auto" rows={6} value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} className={cn(FIELD, "max-h-72 resize-y")} />
      ) : (
        <p dir="auto" tabIndex={0} aria-label={t("messageReview.text")} className="max-h-60 overflow-auto whitespace-pre-wrap break-words pt-1.5 text-[14px] leading-[21px] text-ink">{message.text}</p>
      )}
      {message.attachments ? <p className="text-[13px] leading-5 text-ink-secondary">{t(message.attachments === 1 ? "messageReview.attachments.one" : "messageReview.attachments", { count: message.attachments })}</p> : null}
    </div>
  );
}

export function PurchaseSummaryView({ purchase }: { purchase: PurchaseSummary }) {
  return (
    <div data-purchase-summary="" className="space-y-2.5 rounded-[14px] bg-(--card-code-fill) px-3.5 py-3">
      <p dir="auto" className="flex items-center gap-1.5 text-[13px] text-ink-secondary">
        <Store size={13} aria-hidden="true" className="shrink-0" />
        <span className="min-w-0 truncate">{purchase.merchant}</span>
      </p>
      <ul data-purchase-items="" tabIndex={0} aria-label={t("purchase.recordTitle", { merchant: purchase.merchant })} className="max-h-40 space-y-1 overflow-y-auto overscroll-contain">
        {purchase.items.map((item, index) => (
          <li key={index} className="flex min-w-0 items-baseline gap-2 text-[14px] leading-5 text-ink">
            <span className="shrink-0 tabular-nums text-ink-secondary">{item.quantity} ×</span>
            <span dir="auto" className="min-w-0 flex-1 break-words">{item.name}</span>
            {item.price && <span className="shrink-0 tabular-nums">{item.price}</span>}
          </li>
        ))}
      </ul>
      <div className="space-y-1">
        {purchase.shipping && <Row label={t("purchase.shipping")}>{purchase.shipping}</Row>}
        <div className="flex items-baseline justify-between gap-3 text-[15px] font-semibold leading-[22px] text-ink">
          <span>{t("purchase.total")}</span>
          <span className="tabular-nums">{purchase.total}</span>
        </div>
      </div>
      {(purchase.paymentMethod || purchase.address || purchase.delivery) && (
        <div className="space-y-1">
          {purchase.paymentMethod && <p dir="auto" className="flex items-center gap-1.5 text-[13px] text-ink-secondary"><CreditCard size={13} aria-hidden="true" className="shrink-0" />{purchase.paymentMethod}</p>}
          {purchase.address && <p dir="auto" className="flex items-start gap-1.5 text-[13px] text-ink-secondary"><MapPin size={13} aria-hidden="true" className="mt-0.5 shrink-0" /><span className="min-w-0 break-words">{purchase.address}</span></p>}
          {purchase.delivery && <Row label={t("purchase.arrives")}>{purchase.delivery}</Row>}
        </div>
      )}
    </div>
  );
}

type Outcome = { mark: "done" | "not-done" | "waiting" | "warning"; line: string };

const appOf = ({ email, messageReview, outboundRequest }: OptionCardData): string => email?.app ?? messageReview?.app ?? outboundRequest?.app ?? "";

function sendOutcome({ sendResult, ...card }: OptionCardData): Outcome {
  switch (sendResult?.state) {
    case undefined: return { mark: "done", line: t("emailReview.approved") };
    case "sending": return { mark: "waiting", line: t("emailReview.sending") };
    case "failed": return { mark: "not-done", line: t("emailReview.failed") };
    case "unknown": return { mark: "warning", line: t("emailReview.unknown", { app: appOf(card) }) };
    case "sent": return sendResult.refused?.length
      ? { mark: "warning", line: t("emailReview.sentExcept", { addresses: sendResult.refused.join(", ") }) }
      : { mark: "done", line: t("emailReview.sent") };
  }
}

/** What a settled purchase, email or message card says happened. */
function reviewOutcome(card: OptionCardData): Outcome {
  const allowed = card.answered === "allow" && !card.expired;
  if (card.purchase) {
    if (card.purchase.recorded) return { mark: "done", line: t("purchase.recorded") };
    return { mark: allowed ? "done" : "not-done", line: t(allowed ? "purchase.confirmed" : card.answered === "unavailable" || card.expired ? "purchase.expired" : "purchase.cancelled") };
  }
  if (allowed) return sendOutcome(card);
  if (card.waits && card.answered === "unavailable") return { mark: "not-done", line: t("emailReview.gone") };
  return { mark: "not-done", line: t(card.answered === "unavailable" || card.expired ? "emailReview.expired" : "emailReview.notSent") };
}

const OUTCOME_MARK = {
  done: <Check size={14} className="shrink-0 text-success" aria-hidden="true" />,
  "not-done": <X size={14} className="shrink-0" aria-hidden="true" />,
  waiting: <Clock size={14} className="shrink-0" aria-hidden="true" />,
  warning: <TriangleAlert size={14} className="shrink-0 text-warning" aria-hidden="true" />,
};

function recordTitle(card: OptionCardData): string {
  if (card.purchase) return t("purchase.recordTitle", { merchant: card.purchase.merchant });
  if (card.messageReview) return t(card.messageReview.post ? "messageReview.postRecordTitle" : "messageReview.recordTitle", { app: card.messageReview.app });
  return card.email && card.email.app === card.email.from ? t("email.title") : t("emailReview.recordTitle", { app: appOf(card) });
}

/** A purchase, email or message card once answered: what was bought or sent, kept in the chat as the record. */
export function ReviewRecord({ card }: { card: OptionCardData }) {
  const outcome = reviewOutcome(card);
  return (
    <div data-review-record={card.purchase ? "purchase" : card.messageReview ? "message" : "email"} className="w-full max-w-[460px] space-y-2 rounded-[20px] bg-panel p-3">
      <p className="px-1 text-[14px] font-semibold leading-5 text-ink">{recordTitle(card)}</p>
      {card.purchase ? <PurchaseSummaryView purchase={card.purchase} /> : card.email ? <EmailReviewView email={card.email} /> : card.messageReview ? <MessageReviewView message={card.messageReview} /> : <AskDetail text={card.subtitle} />}
      <p className="flex items-center gap-1.5 px-1 text-[13px] text-ink-secondary">
        {OUTCOME_MARK[outcome.mark]}
        <span className="min-w-0 break-words">{outcome.line}</span>
      </p>
    </div>
  );
}

export const showsReviewRecord = (card: OptionCardData | undefined): boolean =>
  Boolean(card && (card.purchase || card.email || card.messageReview || card.waits) && (card.answered || card.expired || card.dismissed));

/** Products a bot found, side by side: photo, name, price, shop and a link. Photos load once the person asks. */
export function ProductsMessage({ message }: { message: Message }) {
  const card: ProductsCard | undefined = message.products;
  const [photos, setPhotos] = useState(false);
  const [broken, setBroken] = useState<ReadonlySet<number>>(new Set());
  if (!card?.items.length) return null;
  const hasPhotos = card.items.some((item) => item.image);
  return (
    <div data-products="" className="w-full min-w-0 max-w-full">
      {(card.title || (hasPhotos && !photos)) && (
        <div className="mb-1.5 flex items-center gap-2 px-1">
          {card.title && <p dir="auto" className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink-secondary">{card.title}</p>}
          {hasPhotos && !photos && (
            <button type="button" onClick={() => setPhotos(true)} title={t("attach.externalHidden")}
              className="ms-auto inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[12px] text-ink-secondary hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
              <ImageIcon size={12} aria-hidden="true" />{t("products.showPhotos")}
            </button>
          )}
        </div>
      )}
      <ul role="list" aria-label={card.title ?? t("products.label")} className="-mx-1 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
        {card.items.map((item, index) => (
          <li key={index} className="flex w-44 shrink-0 snap-start flex-col overflow-hidden rounded-[16px] bg-panel pointer-coarse:w-40">
            <div className="flex aspect-[4/3] items-center justify-center overflow-hidden bg-(--card-fill)">
              {item.image && photos && !broken.has(index)
                ? <img src={item.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} onError={() => setBroken((gone) => new Set(gone).add(index))} className="size-full object-contain" />
                : <Store size={22} aria-hidden="true" className="text-ink-tertiary" />}
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-0.5 px-2.5 pb-2.5 pt-2">
              <p dir="auto" className="line-clamp-2 text-[13px] font-medium leading-[18px] text-ink" title={item.name}>{item.name}</p>
              {item.price && <p className="text-[14px] font-semibold tabular-nums leading-5 text-ink">{item.price}</p>}
              {(item.merchant || item.note) && <p dir="auto" className="line-clamp-2 text-[12px] leading-4 text-ink-tertiary">{[item.merchant, item.note].filter(Boolean).join(" · ")}</p>}
              <a href={item.url} target="_blank" rel="noopener noreferrer"
                onClick={(event) => { event.preventDefault(); void openExternalLink(item.url); }}
                className="mt-auto inline-flex items-center gap-1 self-start rounded-full pt-1.5 text-[12px] font-medium text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                {t("products.view")}<ExternalLink size={11} aria-hidden="true" />
              </a>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
