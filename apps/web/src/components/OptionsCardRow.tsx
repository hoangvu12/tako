import type { ReactNode } from "react";
import type { Bot, Message } from "@/state/store";
import { ApprovalCard, showsSettledChange } from "./ApprovalCard";
import { SimpleHelperIntro } from "./SimpleHelperIntro";
import { MessageBoundary } from "./MessageBoundary";
import { OptionCard, shouldHideOnboardingCard, typedPast } from "./OptionCard";
import { QuestionCard } from "./QuestionCard";
import { OpenApproval } from "./OpenApproval";
import { inTheChat, openApproval } from "./PendingApproval";
import { openSuggestion, SuggestedRoutineCard } from "./SuggestedRoutineCard";
import { isQuestionCard } from "@/lib/question-card";
import { JobOfferCard } from "./JobOfferCard";

export function settledCardStays(card: NonNullable<Message["card"]>): boolean {
  const applied: boolean = showsSettledChange(card);
  if (card.stopped || applied) return false;
  if (isQuestionCard(card)) return !card.expired && (card.answered === "answer" || card.dismissed === true || Boolean(card.answeredText));
  return Boolean(card.requestId && card.tool) && (!card.dismissed || card.expired === true);
}

export function settledCardGoes(m: Message): boolean {
  return Boolean(m.card && !m.helperIntro && !openSuggestion(m) && (m.card.answered || m.card.dismissed) && !settledCardStays(m.card));
}

export function optionsCardRow({ message: m, transcript, botId, botName, botColor, threadId, asker }: {
  message: Message;
  transcript: Message[];
  botId: string;
  botName: string;
  botColor?: Bot["color"];
  threadId: string;
  /** The bot that asks: this conversation's. */
  asker?: Bot;
}): ReactNode {
  if (m.helperFollowup) return null;
  const card = m.helperIntro ? (
    <SimpleHelperIntro botId={botId} threadId={threadId} message={m} answered={shouldHideOnboardingCard(m, transcript)}
      followup={transcript.find((entry) => entry.helperFollowup)} />
  ) : m.card?.jobOffer ? (
    <JobOfferCard threadId={threadId} botName={botName} message={m} />
  ) : isQuestionCard(m.card) ? (
    <QuestionCard threadId={threadId} asker={asker ?? (botColor ? { name: botName, color: botColor } : undefined)} message={m} typedPast={typedPast(m, transcript)} />
  ) : inTheChat(m) && openApproval(m) ? (
    <div className="w-full max-w-[560px]"><OpenApproval message={m} threadId={threadId} bot={asker} name={botName} /></div>
  ) : openSuggestion(m) ? (
    <SuggestedRoutineCard threadId={threadId} botName={botName} message={m} />
  ) : m.card?.requestId && m.card.tool ? (
    <ApprovalCard bot={{ name: botName }} message={m} threadId={threadId} />
  ) : shouldHideOnboardingCard(m, transcript) ? null : (
    <OptionCard botId={botId} threadId={threadId} message={m} />
  );
  if (!card) return null;
  return (
    <MessageBoundary fallbackText={m.card?.subtitle || m.card?.title || ""}>
      {card}
    </MessageBoundary>
  );
}
