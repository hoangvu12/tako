import { useState } from "react";
import { Loader2 } from "@/icons";

import { friendlyError } from "@/lib/plain-error";
import { t } from "@/lib/i18n";
import { upperFirst } from "@/lib/lower-first";
import { useAnswerFailed } from "@/lib/use-answer-failed";
import { api, type Message, type OptionCardData } from "@/state/store";
import { AskCard, AskDetail, CARD_BUTTON_MD, cardPrimary, cardSecondary, CardSettledRow } from "./AskCard";
import { plainWhen } from "./ApprovalCard";
import { Icon } from "@/components/atoms/icons/Icon";

export function openSuggestion(message: Message): boolean {
  return Boolean(message.card?.routineRequest?.suggested && !message.card.answered);
}

export function answeredSuggestion(card: OptionCardData): boolean {
  return Boolean(card.routineRequest?.suggested && card.routineRequest.operation.action === "create" && card.answered && !card.undone);
}

export function SuggestionBar({ card }: { card: OptionCardData }) {
  const operation = card.routineRequest!.operation;
  if (operation.action !== "create") return null;
  const { name, instructions, schedule } = operation.routine;
  const added = card.answered !== "deny";
  return (
    <CardSettledRow icon={<Icon name="clock" size={13} />} label={t("chat.suggestedRoutine.title")} tone={added ? "done" : "closed"} ariaLabel={`${t("chat.suggestedRoutine.title")}: ${name}`}
      summary={`${t(added ? "chat.bar.added" : "chat.bar.dismissed")} · ${name}`} title={name}
      detail={<><p>{upperFirst(plainWhen(schedule))}</p><p dir="auto" className="mt-[13px] whitespace-pre-wrap text-[15px] leading-[22px] text-ink">{instructions}</p></>} />
  );
}

export function SuggestedRoutineCard({ threadId, botName, message }: { threadId: string; botName: string; message: Message }) {
  const answerFailed = useAnswerFailed();
  const [sending, setSending] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const card = message.card;
  const operation = card?.routineRequest?.operation;
  if (!card || operation?.action !== "create") return null;
  const { name, instructions, schedule } = operation.routine;
  const add = cardPrimary(CARD_BUTTON_MD);
  const problem = error ?? card.held;

  const answer = async (behavior: "allow" | "deny") => {
    if (sending) return;
    setSending(behavior);
    setError(null);
    try {
      await api(`/api/threads/${threadId}/respond`, { method: "POST", body: JSON.stringify({ requestId: card.requestId, behavior }) });
    } catch (cause) {
      answerFailed({ name: botName, threadId, messageId: message.id }, () => setError(friendlyError(cause)));
    } finally {
      setSending(null);
    }
  };
  const label = (behavior: "allow" | "deny", words: string) => sending === behavior ? <Loader2 size={14} className="animate-spin" /> : words;

  return (
    <AskCard
      source={{ icon: <Icon name="clock" size={14} />, label: t("chat.suggestedRoutine.title") }}
      ariaLabel={`${t("chat.suggestedRoutine.title")}: ${name}`}
      title={name}
      explanation={upperFirst(plainWhen(schedule))}
      footer={!card.expired && (
        <>
          <button type="button" onClick={() => void answer("deny")} disabled={sending !== null} className={cardSecondary(CARD_BUTTON_MD)}>
            {label("deny", t("chat.suggestedRoutine.dismiss"))}
          </button>
          <button type="button" onClick={() => void answer("allow")} disabled={sending !== null} className={add}>
            {label("allow", t("common.add"))}
          </button>
        </>
      )}
    >
      <AskDetail text={instructions} />
      {problem && <p role="alert" className="mt-2 text-[13px] text-danger">{problem}</p>}
    </AskCard>
  );
}
