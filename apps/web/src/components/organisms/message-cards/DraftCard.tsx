import type { ReactNode } from "react";
import { Mail, Pencil, Send } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { pickAlways } from "@/lib/permission-card";
import { useAnswerFailed } from "@/lib/use-answer-failed";
import { useStore, type Bot, type OptionCardData } from "@/state/store";
import type { EmailEdits, EmailReview } from "../../../../../../packages/shared/email-review";
import type { MessageEdits, MessageReview } from "../../../../../../packages/shared/message-review";
import { formatAppBytes } from "@/components/organisms/mini-apps/AppChrome";
import { AppLogo, RuleLine, RuleOnOpenCard, Unasked, unaskedWords, useCardRule } from "./AnsweredBar";
import { BESIDE_ARROW, PausedByRule, useRuleOffer, WaitsUntil, WaysToAllow } from "./PermissionCard";
import { ASK_CARD_LIFT, ASK_CARD_RING, CardSettledRow, CardTitlebar, cardPrimary, cardSecondary, cardTertiary } from "./AskCard";
import { appLogo } from "@/components/organisms/connect-apps/logos";
import type { Pending } from "./PendingApproval";
import { draftEdits, draftKey, draftOf, EmailProblemLine, messageDraftEdits, messageDraftOf, sendOutcome, useEmailDraft, type EmailDraft } from "./ReviewCards";

type DraftCardData = OptionCardData & ({ email: EmailReview } | { messageReview: MessageReview });

export const isDraftCard = (card: OptionCardData | undefined): card is DraftCardData => Boolean(card?.email || card?.messageReview);

const listOf = (addresses: readonly string[] | undefined) => (addresses ?? []).join(", ");

function appName({ email, messageReview }: DraftCardData): string {
  if (messageReview) return messageReview.app;
  return email!.app === email!.from ? t("email.title") : email!.app;
}

function placeOf({ email, messageReview }: DraftCardData): string {
  if (messageReview) return messageReview.to || t("draft.publicPost");
  if (email!.to.length) return listOf(email!.to);
  if (email!.reply) return t(email!.toEveryone ? "emailReview.everyoneThere" : "emailReview.itsSender");
  return listOf(email!.cc) || listOf(email!.bcc);
}

function AppMark({ card }: { card: DraftCardData }) {
  const logo = appLogo(card.email?.app ?? card.messageReview?.app);
  if (!logo) return card.email ? <Mail size={13} /> : <Send size={13} />;
  return <AppLogo logo={logo} />;
}

function Note({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <p dir="auto" className="mt-0.5 break-words text-[14px] leading-5 text-ink-secondary">
      {label && <span className="text-ink-tertiary">{label} </span>}{children}
    </p>
  );
}

function notesOf({ email, messageReview }: DraftCardData, place: "waiting" | "record"): ReactNode {
  if (messageReview) {
    return (
      <>
        {messageReview.account && <Note>{messageReview.account}</Note>}
        {messageReview.from && <Note label={t("emailReview.from")}>{messageReview.from}</Note>}
        {messageReview.reply && <Note>{t("messageReview.reply")}</Note>}
      </>
    );
  }
  const mail = email!;
  return (
    <>
      {mail.to.length > 0 && mail.cc?.length ? <Note label={t("emailReview.cc")}>{listOf(mail.cc)}</Note> : null}
      {(mail.to.length > 0 || mail.cc?.length) && mail.bcc?.length ? <Note label={t("emailReview.bcc")}>{listOf(mail.bcc)}</Note> : null}
      {mail.inReplyTo && <Note label={t("emailReview.inReplyTo")}>{mail.inReplyTo}</Note>}
      {mail.from && (place === "record" || mail.app === mail.from || mail.appHasSeveralAccounts) && <Note label={t("emailReview.from")}>{mail.from}</Note>}
    </>
  );
}

const TEXT = "whitespace-pre-wrap break-words text-[15px] leading-[22px] text-ink";

function DraftText({ card }: { card: DraftCardData }) {
  const subject = card.email?.subject ?? card.messageReview?.subject;
  return (
    <>
      {subject && <p dir="auto" className="break-words text-[15px] font-semibold leading-[22px] text-ink">{subject}</p>}
      <p dir="auto" tabIndex={0} aria-label={t(card.email ? "emailReview.body" : "messageReview.text")} className={cn(TEXT, "max-h-96 overflow-auto")}>
        {card.email?.body ?? card.messageReview?.text}
      </p>
    </>
  );
}

function WhatGoesWithIt({ card }: { card: DraftCardData }) {
  const files = card.email?.files, attachments = card.messageReview?.attachments;
  if (files?.length) {
    return (
      <div className="flex min-w-0 gap-3 pt-2 text-[13px] leading-5">
        <span className="shrink-0 text-ink-tertiary">{t("emailReview.files")}</span>
        <ul className="min-w-0 flex-1 text-ink-secondary">
          {files.map((file, index) => (
            <li key={index} dir="auto" className="break-words">{file.name}{file.size !== undefined && <span className="tabular-nums text-ink-tertiary"> · {formatAppBytes(file.size)}</span>}</li>
          ))}
        </ul>
      </div>
    );
  }
  return attachments ? <p className="pt-2 text-[13px] leading-5 text-ink-secondary">{t(attachments === 1 ? "messageReview.attachments.one" : "messageReview.attachments", { count: attachments })}</p> : null;
}

const FIELD = "w-full min-w-0 rounded-[10px] bg-(--card-fill) px-2.5 py-1.5 text-[14px] leading-5 text-ink placeholder:text-ink-tertiary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus";

function EditRow({ label, dir, value, onChange }: { label: string; dir: "ltr" | "auto"; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex min-w-0 items-center gap-3 text-[13px] leading-5">
      <span className="w-16 shrink-0 text-ink-tertiary">{label}</span>
      <input aria-label={label} dir={dir} value={value} onChange={(event) => onChange(event.target.value)} className={FIELD} />
    </label>
  );
}

function EmailAddressFields({ email, draft, setDraft }: { email: EmailReview; draft: EmailDraft; setDraft: (next: EmailDraft) => void }) {
  const names = [...(email.reply ? [] : ["to" as const]), ...(email.cc?.length ? ["cc" as const] : []), ...(email.bcc?.length ? ["bcc" as const] : [])];
  return (
    <div className="space-y-1.5 pt-1.5">
      {names.map((name) => <EditRow key={name} label={t(`emailReview.${name}`)} dir="ltr" value={draft[name]} onChange={(value) => setDraft({ ...draft, [name]: value })} />)}
      {!email.reply && <EditRow label={t("emailReview.subject")} dir="auto" value={draft.subject} onChange={(subject) => setDraft({ ...draft, subject })} />}
    </div>
  );
}

const QUIET_WORD = "-ms-2 inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-full px-2 text-[13px] leading-[18px] text-ink-secondary hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";

export function DraftCard({ pending, threadId, bot, tag, pager }: { pending: Pending; threadId: string; bot?: Bot; tag?: string; pager?: ReactNode }) {
  const { dispatch } = useStore();
  const answerFailed = useAnswerFailed();
  const card = pending.message.card as DraftCardData;
  const { email, messageReview } = card;
  const [draft, setDraft] = useEmailDraft(draftKey(pending.requestId, card));
  const edits: EmailEdits | MessageEdits | null = draft ? email ? draftEdits(email, draft) : messageDraftEdits(draft) : null;
  const editable = email ? !email.draft : !messageReview!.fixed;
  const waits = card.waits === true;
  const { offer, always, ways } = useRuleOffer(card, pending.requestId);
  const decide = (behavior: "allow" | "deny" | "answer") => {
    if (behavior !== "answer") pickAlways(pending.requestId, false);
    dispatch({
      type: "decideRequest",
      threadId,
      requestId: pending.requestId,
      behavior,
      message: behavior === "deny" ? "Denied by the user." : undefined,
      edits: behavior === "deny" ? undefined : edits ?? undefined,
      ...(behavior === "allow" && always ? { saveRule: true } : {}),
      ...(waits ? { revision: card.revision } : {}),
      onError: (_, showBanner) => answerFailed({ botId: bot?.id, threadId, messageId: pending.message.id }, showBanner),
    });
  };
  const marked = (action: string) => (tag ? { [`data-${tag}-action`]: action } : {});
  const title = t(email ? "emailReview.title" : messageReview!.post ? "messageReview.postTitle" : "messageReview.title");
  return (
    <div role="group" aria-label={title} data-ask-card="draft" className={cn("w-full max-w-[560px] rounded-[24px] text-start", ASK_CARD_RING, ASK_CARD_LIFT)}>
      <CardTitlebar icon={<AppMark card={card} />} label={appName(card)} trailing={card.waitsUntil ? <WaitsUntil at={card.waitsUntil} /> : undefined} />
      <div className="px-4 pt-2">
        {!(draft && email && !email.reply) && <p dir="auto" className="break-words text-[15px] font-semibold leading-[22px] text-ink">{placeOf(card)}</p>}
        {notesOf(card, "waiting")}
        {card.askFirstRule && <p dir="auto" className="break-words text-[14px] leading-5 text-ink-secondary"><PausedByRule rule={card.askFirstRule} /></p>}
        {draft && email && <EmailAddressFields email={email} draft={draft} setDraft={setDraft} />}
      </div>
      <div className="px-4 pt-3">
        {draft
          ? <textarea aria-label={t(email ? "emailReview.body" : "messageReview.text")} dir="auto" rows={email ? 8 : 6} value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} className={cn(FIELD, "mt-1 max-h-72 resize-y")} />
          : <DraftText card={card} />}
        <WhatGoesWithIt card={card} />
        {card.emailProblem && <div className="pt-3"><EmailProblemLine problem={card.emailProblem} /></div>}
        <RuleOnOpenCard card={card} requestId={pending.requestId} threadId={threadId} className="pt-3" />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1.5 px-4 pb-4 pt-5">
        {pager}
        <div className="me-auto flex items-center gap-1.5">
          {editable && (
            <button type="button" aria-pressed={Boolean(draft)} onClick={() => setDraft(draft ? null : email ? draftOf(email) : messageDraftOf(messageReview!))} className={QUIET_WORD}>
              {!draft && <Pencil size={13} aria-hidden="true" />}
              {draft ? t("emailReview.undoEdits") : t("emailReview.edit")}
            </button>
          )}
          {draft && waits && <button type="button" disabled={!edits} onClick={() => decide("answer")} className={cardSecondary()}>{t("common.save")}</button>}
        </div>
        <button type="button" {...marked("deny")} data-approval-deny="" onClick={() => { decide("deny"); setDraft(null); }} className={cardTertiary()}>{t("emailReview.dontSend")}</button>
        <span className="inline-flex shrink-0">
          <button type="button" {...marked("allow")} data-approval-allow="" disabled={Boolean(draft && !edits)} onClick={() => { decide("allow"); setDraft(null); }} className={cn(cardPrimary(), offer && BESIDE_ARROW)}>
            {t(email ? "emailReview.send" : messageReview!.post ? "messageReview.post" : "draft.sendMessage")}
          </button>
          {offer && <WaysToAllow rows={ways} buttonClassName={cardPrimary()} />}
        </span>
      </div>
    </div>
  );
}

function draftOutcome(card: DraftCardData): { line: string; tone: "done" | "closed" | "expired" | "failed" } {
  if (card.answered === "allow" && !card.expired) {
    const { mark, line } = sendOutcome(card);
    return { line, tone: mark === "done" ? "done" : mark === "waiting" ? "expired" : "failed" };
  }
  if (card.waits && card.answered === "unavailable") return { line: t("emailReview.gone"), tone: "expired" };
  if (card.answered === "unavailable" || card.expired) return { line: t("emailReview.expired"), tone: "expired" };
  return { line: t("draft.discarded"), tone: "closed" };
}

export function DraftRecord({ card, threadId }: { card: DraftCardData; threadId?: string }) {
  const { line, tone } = draftOutcome(card);
  const { saved, line: savedRule, nextTimeOnPhone, action, below } = useCardRule(card, threadId, tone === "failed" || tone === "closed");
  const sentEmail = Boolean(card.email) && tone === "done" && card.sendResult?.state === "sent" && !card.sendResult.refused?.length;
  const happened = sentEmail ? t("emailReview.sentTo", { to: placeOf(card) }) : `${line} · ${placeOf(card)}`;
  return (
    <CardSettledRow icon={<AppMark card={card} />} label={saved ? t("permCard.ruleSaved") : appName(card)} summary={saved ?? happened} tone={tone}
      ariaLabel={t(card.email ? "emailReview.recordTitle" : card.messageReview!.post ? "messageReview.postRecordTitle" : "messageReview.recordTitle", { app: appName(card) })}
      title={saved ? happened : sentEmail ? undefined : placeOf(card)} action={action} below={below}
      detail={<div className="pt-0.5">{notesOf(card, "record")}<div className="pt-3"><DraftText card={card} /><WhatGoesWithIt card={card} />{card.underRule ? <RuleLine title={t("permCard.underRule")} rule={card.underRule} /> : card.autoApplied && tone === "done" && <Unasked words={unaskedWords("sent", card.notAskedBecause)} />}{savedRule}{nextTimeOnPhone}</div></div>} />
  );
}
