import { useState } from "react";

import type { JobOffer, JobOfferAnswer, JobOfferIcon } from "../../../../../../packages/shared/check-in";
import { Bell, Box, Calendar, Check, ChevronLeft, ChevronRight, CreditCard, FileText, Heart, House, Lightbulb, Mail, MessageSquare, Plane, Search, Store, type GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { listingDomain, siteIconUrl } from "@/lib/site-icon";
import { useAnswerFailed } from "@/lib/use-answer-failed";
import { api, type Message } from "@/state/store";
import { ASK_CARD_LIFT, ASK_CARD_RING, ASK_ICON_SHAPE, CARD_BUTTON_MD, cardPrimary, cardSecondary, cardTertiary } from "./AskCard";

const ICONS: Record<JobOfferIcon, GlyphIcon> = {
  email: Mail, calendar: Calendar, reminder: Bell, message: MessageSquare, shopping: Store, delivery: Box,
  travel: Plane, finance: CreditCard, document: FileText, research: Search, home: House, health: Heart,
};

type Press = "start" | "skip";

function OfferIcon({ offer }: { offer: JobOffer }) {
  const [broken, setBroken] = useState(false);
  const site = broken ? null : siteIconUrl(listingDomain(offer.siteUrl));
  const Drawn = (offer.icon && ICONS[offer.icon]) ?? Lightbulb;
  return (
    <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-[6px] bg-(--card-fill) text-ink-secondary">
      {site ? <img src={site} alt="" className="size-4 rounded-[3px]" onError={() => setBroken(true)} /> : <Drawn size={14} />}
    </span>
  );
}

export function JobOfferCard({ threadId, botName, message }: { threadId: string; botName: string; message: Message }) {
  const offers = message.card?.jobOffer?.offers ?? [];
  const answerFailed = useAnswerFailed();
  const [page, setPage] = useState(() => Math.max(0, offers.findIndex((offer) => offer.state === "open")));
  const [pressed, setPressed] = useState<{ offerId: string; press: Press } | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const saved = offers[Math.min(page, offers.length - 1)];
  if (!saved) return null;
  const sending = pressed?.offerId === saved.id ? pressed.press : null;
  const state = sending === "start" ? "started" : saved.state;
  const problem = failedId === saved.id ? t("jobOffer.failed") : state === "open" && saved.notStarted ? t("jobOffer.notStarted") : null;

  const press = async (kind: Press) => {
    if (pressed) return;
    setPressed({ offerId: saved.id, press: kind });
    setFailedId(null);
    try {
      await api<JobOfferAnswer>(`/api/threads/${threadId}/job-offers/${message.id}/${saved.id}/${kind}`, { method: "POST" });
    } catch {
      answerFailed({ name: botName, threadId, messageId: message.id }, () => setFailedId(saved.id));
    } finally {
      setPressed(null);
    }
  };
  const turn = (to: number) => { setPage(to); setFailedId(null); };
  const start = <button type="button" disabled={pressed !== null} onClick={() => void press("start")} className={state === "skipped" ? cardSecondary(CARD_BUTTON_MD) : cardPrimary(CARD_BUTTON_MD)}>{saved.action ?? t("jobOffer.start")}</button>;
  const arrow = cn(ASK_ICON_SHAPE, cardTertiary(""), "size-7");

  return (
    <div role="group" aria-label={t("jobOffer.label", { title: saved.title })} data-job-offer={state}
      className={cn("w-full max-w-[560px] rounded-[24px] px-4 pb-3 pt-3.5 text-start", ASK_CARD_RING, ASK_CARD_LIFT)}>
      <OfferIcon key={saved.id} offer={saved} />
      <p className={cn("mt-3 break-words text-[15px] font-semibold leading-[22px]", state === "skipped" ? "text-ink-tertiary" : "text-ink")}><bdi dir="auto">{saved.title}</bdi></p>
      <p dir="auto" className={cn("break-words text-[14px] leading-5", state === "skipped" ? "text-ink-tertiary" : "text-ink-secondary")}>{saved.reason}</p>
      {problem && <p role="alert" className="mt-3 text-[13px] leading-[18px] text-danger">{problem}</p>}
      <div className="mt-3 flex min-h-8 flex-wrap items-center justify-end gap-1.5">
        {offers.length > 1 && (
          <div className="-ms-1.5 me-auto flex items-center gap-0.5 text-[13px] leading-[18px] text-ink-secondary">
            <button type="button" disabled={page === 0} onClick={() => turn(page - 1)} aria-label={t("jobOffer.previous")} title={t("jobOffer.previous")} className={arrow}><ChevronLeft size={16} /></button>
            <span className="tabular-nums">{t("jobOffer.position", { position: page + 1, count: offers.length })}</span>
            <button type="button" disabled={page === offers.length - 1} onClick={() => turn(page + 1)} aria-label={t("jobOffer.next")} title={t("jobOffer.next")} className={arrow}><ChevronRight size={16} /></button>
          </div>
        )}
        {state === "started" ? (
          <span className="inline-flex h-[22px] items-center gap-1 rounded-full bg-success/15 px-2 text-[13px] font-medium leading-[18px] text-success">
            <Check size={13} strokeWidth={2.4} aria-hidden="true" />{t("jobOffer.started")}
          </span>
        ) : state === "skipped" ? (
          <>
            <span className="inline-flex h-[22px] items-center rounded-full bg-(--card-fill) px-2 text-[13px] font-medium leading-[18px] text-ink-tertiary">{t("jobOffer.skipped")}</span>
            {start}
          </>
        ) : (
          <>
            <button type="button" disabled={pressed !== null} onClick={() => void press("skip")} className={cardSecondary(CARD_BUTTON_MD)}>{t("jobOffer.skip")}</button>
            {start}
          </>
        )}
      </div>
    </div>
  );
}
