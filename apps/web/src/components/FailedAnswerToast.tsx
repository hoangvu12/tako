import { t } from "@/lib/i18n";
import { dismissFailedAnswer, useFailedAnswers, type FailedAnswer } from "@/state/failed-answers";
import { openInbox } from "@/state/inbox";
import { openThread, useStore } from "@/state/store";
import { Toast } from "./ui/Toast";

export interface FailedAnswerPlace { botId?: string; groupId?: string; threadId: string; messageId: string }

export function FailedAnswerToast({ onOpen }: { onOpen?(place: FailedAnswerPlace): void }) {
  const { state, dispatch } = useStore();
  const failed = useFailedAnswers()[0];
  if (!failed) return null;
  const { threadId, messageId } = failed;
  const owns = (owner: { threadId: string; tasks?: { threadId: string }[] }) => owner.threadId === threadId || owner.tasks?.some((task) => task.threadId === threadId);
  const group = state.groups.find(owns);
  const bot = group ? undefined : state.bots.find(owns);
  const name = state.bots.find((one) => one.id === failed.botId)?.name ?? failed.name ?? (group ?? bot)?.name;
  const open = (answer: FailedAnswer) => {
    dismissFailedAnswer(answer);
    if (!onOpen && answer.inInbox) return openInbox(dispatch, { reading: messageId });
    if (!threadId) return;
    if (onOpen) return onOpen({ ...(group ? { groupId: group.id } : { botId: bot?.id ?? failed.botId }), threadId, messageId });
    if (openThread(dispatch, { botId: bot?.id ?? failed.botId ?? "", threadId }, state)) dispatch({ type: "focusMessage", threadId, messageId });
  };
  return <Toast key={`${threadId}:${messageId}`} data-notice-toast="answer-failed" tone="error" text={name ? t("ask.notReceived", { name }) : t("ask.error")}
    action={{ label: t("ask.answerAgain"), onClick: () => open(failed) }} onDone={() => dismissFailedAnswer(failed)} />;
}
