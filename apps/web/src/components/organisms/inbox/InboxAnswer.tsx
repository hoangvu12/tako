import { useState, type ReactNode } from "react";
import { Check, ExternalLink } from "@/icons";
import type { InboxRow } from "../../../../../../packages/shared/inbox";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { AnswersInInbox, useAnswerFailed } from "@/lib/use-answer-failed";
import { keepUnsentWords, replyToInboxRow, useAnswerWords } from "@/state/inbox";
import { ASK_QUIET_ANSWER, AskError, AskReply } from "@/components/organisms/message-cards/AskCard";
import { OpenApproval } from "@/components/organisms/message-cards/OpenApproval";
import { ConnectorCard } from "@/components/organisms/message-cards/ConnectorCard";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { QuestionCard } from "@/components/organisms/message-cards/QuestionCard";
import { SecretRequestCard } from "@/components/organisms/message-cards/SecretRequestCard";
import { SignInRequestCard } from "@/components/organisms/message-cards/SignInRequestCard";
import { asMessage, singleQuestion, type InboxAnswerKind } from "./inbox-answer";
import { InboxQuestionAnswer } from "./InboxQuestionAnswer";
import { useInboxActions } from "./use-inbox-actions";

interface AnswerProps { row: InboxRow; threadId: string; asker?: Bot }

function QuestionAnswer({ row, threadId, asker }: AnswerProps) {
  const { answer } = useInboxActions();
  const question = singleQuestion(row);
  if (!question) return <QuestionCard threadId={threadId} asker={asker} message={asMessage(row)} />;
  return <InboxQuestionAnswer row={row} question={question}
    onAnswer={(response, note) => answer(row, response, { note })} />;
}

function ApprovalAnswer({ row, threadId, asker }: AnswerProps) {
  return <OpenApproval message={asMessage(row)} threadId={threadId} bot={asker} name={asker?.name ?? row.from.name} tag="inbox" />;
}

function ReviewAnswer(props: AnswerProps) {
  const { row } = props;
  const { openInChat } = useInboxActions();
  if (row.card?.waits) return <ApprovalAnswer {...props} />;
  return (
    <div className="space-y-2">
      <p className="text-[13px] text-ink-secondary">{t("inbox.reviewInChat")}</p>
      <button type="button" onClick={() => openInChat(row)} className={ASK_QUIET_ANSWER}><ExternalLink size={15} aria-hidden="true" />{t("inbox.action.openInChat")}</button>
    </div>
  );
}

function PasswordAnswer({ row, threadId, asker }: AnswerProps) {
  return asker ? <SecretRequestCard botId={asker.id} threadId={threadId} message={asMessage(row)} /> : null;
}

function ConnectAnswer({ row, threadId }: AnswerProps) {
  const botId = row.from.botId;
  return botId ? <ConnectorCard botId={botId} threadId={threadId} message={asMessage(row)} /> : null;
}

function SignInAnswer({ row, threadId, asker }: AnswerProps) {
  const botId = row.from.botId;
  return botId ? <SignInRequestCard botId={botId} botName={asker?.name ?? row.from.name} color={asker?.color} threadId={threadId} message={asMessage(row)} /> : null;
}

function DoneButton({ row }: AnswerProps) {
  const { run } = useInboxActions();
  if (row.tab !== "info") return null;
  return <button type="button" data-inbox-action="done" onClick={() => run(row, "done")} className={ASK_QUIET_ANSWER}><Check size={15} aria-hidden="true" />{t("common.done")}</button>;
}

function ReplyAnswer(props: AnswerProps) {
  const { row, threadId } = props;
  const answerFailed = useAnswerFailed();
  const [reply, setReply] = useAnswerWords(row.id);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const send = async (text: string) => {
    if (sending) return;
    setSending(true);
    setFailed(false);
    keepUnsentWords(row.id, "");
    try {
      await replyToInboxRow(row, text);
      setReply("");
    } catch {
      keepUnsentWords(row.id, text);
      answerFailed({ botId: row.from.botId, name: row.from.name, threadId, messageId: row.id }, () => setFailed(true));
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="space-y-2">
      <AskReply label={t("inbox.reply.placeholder")} placeholder={t("inbox.reply.placeholder")} value={reply} onChange={setReply}
        onSend={(text) => void send(text)} sending={sending} multiline />
      {failed && <AskError>{t("ask.error")}</AskError>}
      <DoneButton {...props} />
    </div>
  );
}

const ANSWERS: Record<InboxAnswerKind, (props: AnswerProps) => ReactNode> = {
  question: QuestionAnswer,
  approval: ApprovalAnswer,
  review: ReviewAnswer,
  password: PasswordAnswer,
  "sign-in": SignInAnswer,
  connect: ConnectAnswer,
  reply: ReplyAnswer,
  none: DoneButton,
};

export function InboxAnswer({ kind, row, asker }: { kind: InboxAnswerKind; row: InboxRow; asker?: Bot }) {
  const Answer = ANSWERS[kind];
  const content = <Answer row={row} threadId={row.origin.threadId} asker={asker} />;
  return (
    <AnswersInInbox value>
      <div data-inbox-answer-kind={kind}>{asker ? <OnBotDevice of={asker}>{content}</OnBotDevice> : content}</div>
    </AnswersInInbox>
  );
}
