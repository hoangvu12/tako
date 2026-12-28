import type { Message } from "@/state/store";
import { isQuestionCard } from "@/lib/question-card";
import { t } from "@/lib/i18n";
import { followUpKeyGlyphs } from "@/lib/follow-up";
import type { SendKey } from "@/lib/send-key";
import type { FollowUpDefault } from "../../../../../../packages/shared/follow-up";

export const SIMPLE_COMPOSER = "composer-pill flex flex-col justify-end bg-composer px-[9px] pt-[7px] pb-[9px] inset-ring-[0.5px] inset-ring-ink/[0.12] hover:inset-ring-ink/[0.24] focus-within:inset-ring-ink/[0.24] data-[drag-over]:inset-ring-accent shadow-(--composer-shadow)";

export function composerPlaceholder({ approval, attaching, attached = false, listening, transcribing = false, replying, busy, goal, botName, invitation, setupHint, question = false, shortHint = false }: {
  question?: boolean;
  shortHint?: boolean;
  approval: boolean;
  attaching: boolean;
  attached?: boolean;
  listening: boolean;
  transcribing?: boolean;
  replying: boolean;
  busy: boolean;
  goal: boolean;
  botName: string;
  invitation?: string;
  setupHint: string | null | undefined;
}): string {
  if (approval) return t(shortHint ? "mobile.composer.approval" : "composer.placeholder.approval");
  if (attaching) return t("composer.placeholder.attaching");
  if (listening) return t("composer.placeholder.listening");
  if (transcribing) return t("composer.voice.transcribing");
  if (replying && !busy) return t("composer.placeholder.reply");
  if (question) return t(shortHint ? "question.answerPlaceholder" : "composer.placeholder.question");
  if (attached && !shortHint) return t("composer.placeholder.attached");
  if (!busy && goal) return t("composer.placeholder.goalSolo", { name: botName });
  if (!busy && setupHint) return setupHint;
  return invitation ?? t("composer.placeholder.bot", { name: botName });
}

export function sendLabels({ busy, canSteer, name, sendLabel }: { busy: boolean; canSteer: boolean; name: string; sendLabel: string }): { label: string; title: string } {
  if (busy && canSteer) {
    const steer = t("composer.send.steerSimple", { name });
    return { label: steer, title: steer };
  }
  if (busy) {
    const queue = t("composer.send.queueSimple", { name });
    return { label: queue, title: queue };
  }
  return { label: t("composer.send.message"), title: `${t("chat.send")} (${sendLabel})` };
}

export function followUpHintWords(enter: FollowUpDefault, sendKey: SendKey): { text: string; aria: string } {
  const keys = followUpKeyGlyphs(sendKey);
  const words = {
    sendKey: keys.send, alternateKey: keys.alternate,
    first: t(`composer.followUp.hint.${enter}`), other: t(`composer.followUp.hint.${enter === "queue" ? "steer" : "queue"}`),
  };
  return { text: t("composer.followUp.keyHint", words), aria: t("composer.followUp.keyHintAria", words) };
}

export function pendingQuestion(messages: readonly Message[] | undefined): boolean {
  if (!messages) return false;
  for (let index = messages.length - 1; index >= 0; index--) {
    const card = messages[index]!.card;
    if (!card || !isQuestionCard(card)) continue;
    return !card.answered && !card.expired && !card.stopped && !card.dismissed;
  }
  return false;
}
