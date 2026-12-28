import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Shown } from "@/state/server-data/use-read";
import { useStore, type Bot } from "@/state/store";
import type { LibraryView } from "../../../../../../packages/shared/memory-library";
import { ChevronRight } from "@/icons";
import { Pressable } from "@/components/atoms/Pressable";
import { Button } from "@/components/atoms/Button";
import { openBotSettingsPage } from "@/components/organisms/bot-panel/panel-link";
import { LabelAction, MemoryReadError, rowCls } from "@/components/molecules/rows";
import { Heading } from "@/components/molecules/Heading";
import { Surface } from "@/components/molecules/RoutineRows";
import { ageOf } from "./age";
import { useReviewAnswer } from "./use-review-answer";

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

export function ReviewLearningsPage({ bot, memory }: { bot: Bot; memory: Shown<LibraryView> }) {
  const { dispatch } = useStore();
  const { answering, error, approve, reject } = useReviewAnswer(bot.id);
  const { value, failed, askAgain } = memory;
  const review = value?.review ?? [], approved = value?.approved ?? [];
  return (
    <div data-review-learnings={review.length} className="@container">
      <header className="px-3.5">
        <h2 className="m-0 text-[17px] font-semibold leading-6 text-ink">{t("reviewLearnings.title")}</h2>
        <p role={error ? "alert" : undefined} className={cn("m-0 text-pretty text-[13px] leading-[18px]", error ? "text-danger" : "text-ink-secondary")}>{error ?? t("reviewLearnings.about", { name: bot.name })}</p>
      </header>
      <section aria-labelledby="review-learnings-waiting">
        <Heading id="review-learnings-waiting" end={value && failed && <LabelAction onClick={() => void askAgain()}>{t("common.notRefreshed")}</LabelAction>}>
          {t("reviewLearnings.toReview")}
          {review.length > 0 && <span className="ms-2 font-medium tabular-nums text-ink">{review.length}</span>}
        </Heading>
        <Surface className="mt-0">
          {!value && (failed ? <MemoryReadError readAgain={askAgain} /> : <div aria-busy="true" className={rowCls} />)}
          {value && review.length === 0 && <p className={cn(rowCls, "m-0 text-[13px] leading-[18px] text-ink-secondary")}>{t("reviewLearnings.none")}</p>}
          {review.map((fact) => (
            <Learning key={fact.id} id={fact.id} text={fact.text} about={t("reviewLearnings.heldLine", { from: t(`reviewLearnings.from.${fact.from}`), age: ageOf(fact.learnedAt) })}>
              <div className="ms-auto flex shrink-0 gap-2">
                <Button size="row" busy={answering?.id === fact.id && answering.as === "reject"} disabled={answering !== null} aria-label={t("reviewLearnings.rejectLine", { note: clipped(fact.text) })} onClick={() => reject(fact.id)}>{t("reviewLearnings.reject")}</Button>
                <Button look="primary" size="row" busy={answering?.id === fact.id && answering.as === "approve"} disabled={answering !== null} aria-label={t("reviewLearnings.approveLine", { note: clipped(fact.text) })} onClick={() => approve(fact.id)}>{t("reviewLearnings.approve")}</Button>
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
        <Pressable look="row" data-review-learnings-action="memory" onClick={() => openBotSettingsPage(dispatch, bot.id, "memory")} className={rowCls}>
          <span className="min-w-0 flex-1 text-[13px] font-medium leading-[18px] text-ink">{t("botPanel.memoryRow")}</span>
          <ChevronRight size={14} aria-hidden="true" className="shrink-0 -translate-y-px text-ink-tertiary rtl:-scale-x-100" />
        </Pressable>
      </Surface>
    </div>
  );
}
