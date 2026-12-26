import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import { ChevronRight } from "../../icons";
import { openBotSettingsPage } from "../bot-panel/panel-link";
import { rowCls } from "../bot-panel/rows";
import { Heading } from "../check-in/Heading";
import { pillCls, primaryPillCls, Surface } from "../routines/RoutineRows";
import { ageOf } from "./age";
import { useReviewAnswer, type Learnings } from "./use-review-learnings";

const LABEL_MAX = 60;
const clipped = (text: string) => (text.length > LABEL_MAX ? `${text.slice(0, LABEL_MAX - 1).trimEnd()}…` : text);

function Learning({ id, text, about, children }: { id: string; text: string; about: string; children?: ReactNode }) {
  return (
    <div data-learning={id} className={cn(rowCls, "@max-[420px]:flex-wrap")}>
      <div className="min-w-0 flex-1 @max-[420px]:basis-full">
        <div data-selectable="" className="text-pretty text-[13px] leading-[18px] text-ink [overflow-wrap:anywhere]">{text}</div>
        <p className="m-0 text-[12px] leading-4 tabular-nums text-ink-secondary">{about}</p>
      </div>
      {children}
    </div>
  );
}

export function ReviewLearningsPage({ bot, learnings }: { bot: Bot; learnings: Learnings }) {
  const { dispatch } = useStore();
  const { busy, error, approve, reject } = useReviewAnswer(bot.id);
  const { review, approved } = learnings;
  return (
    <div data-review-learnings={review.length} className="@container">
      <header className="px-3.5">
        <h2 className="m-0 text-[17px] font-semibold leading-6 text-ink">{t("reviewLearnings.title")}</h2>
        <p role={error ? "alert" : undefined} className={cn("m-0 text-pretty text-[13px] leading-[18px]", error ? "text-danger" : "text-ink-secondary")}>{error ?? t("reviewLearnings.about", { name: bot.name })}</p>
      </header>
      <section aria-labelledby="review-learnings-waiting">
        <Heading id="review-learnings-waiting">
          {t("reviewLearnings.toReview")}
          {review.length > 0 && <span className="ms-2 font-medium tabular-nums text-ink">{review.length}</span>}
        </Heading>
        <Surface className="mt-0">
          {review.length === 0 && <p className={cn(rowCls, "m-0 text-[13px] leading-[18px] text-ink-secondary")}>{t("reviewLearnings.none")}</p>}
          {review.map((fact) => (
            <Learning key={fact.id} id={fact.id} text={fact.text} about={t("reviewLearnings.heldLine", { from: t(`reviewLearnings.from.${fact.from}`), age: ageOf(fact.learnedAt) })}>
              <div className="ms-auto flex shrink-0 gap-2">
                <button type="button" disabled={busy} aria-label={t("reviewLearnings.rejectLine", { note: clipped(fact.text) })} onClick={() => reject(fact.id)} className={pillCls}>{t("reviewLearnings.reject")}</button>
                <button type="button" disabled={busy} aria-label={t("reviewLearnings.approveLine", { note: clipped(fact.text) })} onClick={() => approve(fact.id)} className={primaryPillCls}>{t("reviewLearnings.approve")}</button>
              </div>
            </Learning>
          ))}
        </Surface>
      </section>
      {approved.length > 0 && (
        <section aria-labelledby="review-learnings-recent">
          <Heading id="review-learnings-recent">{t("reviewLearnings.recent")}</Heading>
          <Surface className="mt-0">
            {approved.map((fact) => <Learning key={fact.id} id={fact.id} text={fact.text} about={t("reviewLearnings.approved", { age: ageOf(fact.approvedAt) })} />)}
          </Surface>
        </section>
      )}
      <Surface className="mt-6">
        <button type="button" data-review-learnings-action="memory" onClick={() => openBotSettingsPage(dispatch, bot.id, "memory")}
          className={cn(rowCls, "w-full cursor-pointer text-start hover:bg-ink/[0.035] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus")}>
          <span className="min-w-0 flex-1 text-[13px] font-medium leading-[18px] text-ink">{t("botPanel.memoryRow")}</span>
          <ChevronRight size={14} aria-hidden="true" className="shrink-0 -translate-y-px text-ink-tertiary rtl:-scale-x-100" />
        </button>
      </Surface>
    </div>
  );
}
