import { useMemo, useState } from "react";
import { Check, Mic } from "@/icons";
import { useStore, type Message } from "@/state/store";
import { cn } from "@/lib/cn";
import { namingBots } from "@/lib/event-of";
import { t } from "@/lib/i18n";
import { useAnswerFailed } from "@/lib/use-answer-failed";
import {
  answerWithoutPreamble,
  formatQuestionAnswers,
  MAX_CUSTOM_ANSWER,
  questionAnswersByQuestion,
  type AskQuestion,
} from "../../../../../../packages/shared/ask-question";
import {
  AskCard,
  AskChoices,
  AskError,
  AskReply,
  AskSettledLine,
  ASK_CARD,
  ChoiceLetter,
  choiceLetter,
  returnFocusToComposer,
  settledAnswer,
  type Asker,
} from "./AskCard";
import { TabList, TabPanel, Tabs } from "@/components/atoms/Tabs";
import { TextButton } from "@/components/atoms/TextButton";
import { Button } from "@/components/atoms/Button";
import { EventRow, WordsWithFaces } from "@/components/organisms/chat/EventRow";
import { ExpandableText } from "@/components/organisms/message-cards/ExpandableText";
import { GROK_BOT_FILLS } from "@/lib/user-bubble-tone";
import type { TakoColor } from "@/lib/mascot";

interface Draft {
  picked: string[];
  custom: string;
}

const EMPTY: Draft = { picked: [], custom: "" };
const TITLE_MAX = 160;

export function cardQuestions(card: NonNullable<Message["card"]>): AskQuestion[] {
  if (card.questionRequest?.questions.length) return card.questionRequest.questions;
  if (!card.subtitle && !card.title) return [];
  return [{ question: card.subtitle || card.title, options: card.options.map((label) => ({ label })), ...(card.fixedOptions && card.options.length ? { custom: false as const } : {}) }];
}

export function answersInOneTap(questions: readonly AskQuestion[]): boolean {
  return questions.length === 1 && !questions[0]!.multiSelect && questions[0]!.options.length > 0;
}

function answersOf(draft: Draft): string[] {
  const custom = draft.custom.trim();
  return custom ? [...draft.picked, custom] : draft.picked;
}

function tabLabel(question: AskQuestion, index: number): string {
  return question.header ?? t("question.tab.numbered", { index: index + 1 });
}

export function settledQuestionLine(
  questions: readonly AskQuestion[],
  answer: string | null | undefined,
): { label: string; value: string } {
  if (!answer) return { label: t("question.status.answered"), value: "" };
  const byQuestion = questionAnswersByQuestion(answer, questions);
  const flat = (text: string) => text.replace(/\s+/g, " ").trim();
  if (questions.length === 1) {
    const only = questions[0]!;
    const value = byQuestion[only.question] ?? answerWithoutPreamble(answer);
    return { label: only.header ?? only.question, value: flat(value) };
  }
  const parts = questions.flatMap((question, index) => {
    const value = byQuestion[question.question];
    return value ? [`${tabLabel(question, index)}: ${flat(value)}`] : [];
  });
  return {
    label: t("question.status.answered"),
    value: parts.length ? parts.join(" · ") : flat(answerWithoutPreamble(answer)),
  };
}

export function QuestionCard({
  threadId,
  asker,
  message,
  typedPast = false,
}: {
  threadId: string;
  asker?: Asker;
  message: Message;
  typedPast?: boolean;
}) {
  const { dispatch } = useStore();
  const answerFailed = useAnswerFailed();
  const { card, id: requestMessage } = message;
  const questions = useMemo(() => (card ? cardQuestions(card) : []), [card]);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [active, setActive] = useState(0);
  const [sent, setSent] = useState<{ label?: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  if (!card?.requestId || !questions.length) return null;
  if (decidedByBot(card)) return <DecidedQuestion threadId={threadId} messageId={requestMessage} asker={asker} card={card} questions={questions} />;
  if (card.answered || card.dismissed || card.expired || card.stopped) return <SettledQuestion card={card} questions={questions} asker={asker} />;

  const currentIndex = Math.min(active, questions.length - 1);
  const current = questions[currentIndex]!;
  const draft = drafts[currentIndex] ?? EMPTY;
  const oneTap = answersInOneTap(questions);
  const answered = questions.map((_, index) => answersOf(drafts[index] ?? EMPTY).length > 0);
  const complete = answered.every(Boolean);
  const sending = sent !== null && !failed;
  const multi = Boolean(current.multiSelect);
  const freeText = current.custom !== false;
  const single = questions.length === 1;
  const title = single && current.question.length <= TITLE_MAX ? current.question : single && current.header ? current.header : null;
  const update = (index: number, next: Partial<Draft>) =>
    setDrafts((previous) => ({ ...previous, [index]: { ...(previous[index] ?? EMPTY), ...next } }));

  function send(final: Record<number, Draft>, label?: string) {
    if (sending || !card?.requestId) return;
    const answers = questions.map((_, index) => answersOf(final[index] ?? EMPTY));
    if (answers.some((entry) => !entry.length)) return;
    const message = card.questionRequest ? formatQuestionAnswers(questions, answers) : answers[0]![0]!;
    if (!message) return;
    setFailed(null);
    setSent({ label });
    returnFocusToComposer();
    dispatch({ type: "decideRequest", threadId, requestId: card.requestId, behavior: "answer", message,
      onError: (reason) => answerFailed({ name: asker?.name, threadId, messageId: requestMessage }, () => setFailed(answerFailure(reason))) });
  }

  const choose = (label: string) => {
    if (sending) return;
    if (multi) {
      update(currentIndex, { picked: draft.picked.includes(label) ? draft.picked.filter((entry) => entry !== label) : [...draft.picked, label] });
      return;
    }
    const next = { ...drafts, [currentIndex]: { picked: [label], custom: "" } };
    setDrafts(next);
    if (oneTap) {
      send(next, label);
      return;
    }
    const open = questions.findIndex((_, index) => index !== currentIndex && !answersOf(next[index] ?? EMPTY).length);
    if (open >= 0) setActive(open);
  };

  const typed = (text: string) => {
    const next = { ...drafts, [currentIndex]: { picked: multi ? draft.picked : [], custom: text } };
    setDrafts(next);
    if (questions.every((_, index) => answersOf(next[index] ?? EMPTY).length > 0)) send(next);
  };

  const ask = (
    <>
      {!title && <ExpandableText text={current.question} className="mb-3 text-lead text-ink" />}
      {multi && <p className="-mt-1 mb-2 text-[12px] text-ink-tertiary">{t("question.multiHint")}</p>}
      {current.options.length > 0 && (
        <div data-quiet={typedPast || undefined}>
          <AskChoices
            choices={current.options}
            label={current.question}
            multi={multi}
            picked={draft.picked}
            sending={sending && oneTap ? sent?.label ?? null : null}
            disabled={sending && !oneTap}
            quiet={typedPast}
            onPick={choose}
          />
        </div>
      )}
      {freeText && (
        <div className={current.options.length > 0 ? "mt-px" : undefined}>
          <AskReply
            letter={current.options.length ? choiceLetter(current.options.length) : undefined}
            label={current.options.length ? t("question.somethingElse") : current.question}
            placeholder={current.options.length ? t("question.somethingElse") : t("question.answerPlaceholder")}
            value={draft.custom}
            onChange={(value) => update(currentIndex, { custom: value })}
            onSend={typed}
            sending={sending && !sent?.label}
            maxLength={MAX_CUSTOM_ANSWER}
            multiline={!current.options.length}
          />
        </div>
      )}
    </>
  );

  return (
    <AskCard
      ariaLabel={t("question.aria.card")}
      title={title ?? (asker ? t("question.card.named", { name: asker.name }) : t("question.card.title"))}
      meta={!single ? t("question.progress", { answered: answered.filter(Boolean).length, count: questions.length }) : undefined}
      footer={!oneTap && current.options.length > 0 ? (
        <Button size="card" look="primary" onClick={() => send(drafts)} busy={sending} disabled={!complete}>
          {multi && single ? t("question.done") : questions.length > 1 ? t("question.submitAll") : t("question.submit")}
        </Button>
      ) : undefined}
    >
      {card.questionRequest?.origin === "output" && <p className="-mt-1 mb-2 text-[12px] text-ink-secondary">{t("question.origin.badge")}</p>}
      {single ? ask : (
        <Tabs value={String(currentIndex)} onValueChange={(index) => setActive(Number(index))}>
          <TabList
            label={t("question.aria.tabs")}
            className="-mx-2 -mt-1 mb-3 flex-wrap"
            tabs={questions.map((question, index) => ({
              value: String(index),
              label: <span className="flex items-center gap-1.5">{answered[index] && <Check size={13} strokeWidth={2.4} aria-hidden="true" className="shrink-0 text-success" />}{tabLabel(question, index)}</span>,
            }))}
          />
          <TabPanel value={String(currentIndex)}>{ask}</TabPanel>
        </Tabs>
      )}
      {failed && <AskError>{failed}</AskError>}
    </AskCard>
  );
}

export const decidedByBot = (card: NonNullable<Message["card"]>): boolean => !card.dismissed && !card.expired && !card.stopped
  && ((card.answered === undefined && card.decider !== undefined) || (card.answered === "answer" && card.answeredBy?.kind === "bot"));

function DecidedQuestion({ threadId, messageId, asker, card, questions }: { threadId: string; messageId: string; asker?: Asker; card: NonNullable<Message["card"]>; questions: readonly AskQuestion[] }) {
  const { dispatch } = useStore();
  const answerFailed = useAnswerFailed();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle");
  const decider = { name: card.answeredBy?.kind === "bot" ? card.answeredBy.name : card.decider ?? "" };
  const picked = card.answered ? card.answeredText : undefined;
  const question = questions[0]!.question;
  const send = (text: string) => {
    if (!card.requestId) return;
    setState("sending");
    returnFocusToComposer();
    dispatch({ type: "decideRequest", threadId, requestId: card.requestId, behavior: "answer", message: text,
      onError: () => answerFailed({ name: asker?.name, threadId, messageId }, () => setState("failed")) });
  };
  return (
    <div className="w-full max-w-[560px]">
      <AskSettledLine
        wraps
        ariaLabel={t("question.aria.card")}
        action={!open ? (
          <TextButton onClick={() => setOpen(true)}>{t(picked === undefined ? "question.decided.answer" : "question.decided.change")}</TextButton>
        ) : undefined}
      >
        <WordsWithFaces parts={namingBots(picked === undefined ? "question.decided.deciding" : picked ? "question.decided.picked" : "question.decided.own", [decider]).parts!} />
        {picked && <> <span className="text-ink-secondary">{picked}</span></>}
      </AskSettledLine>
      {open && (
        <div className="mt-2">
          <p dir="auto" className="mb-2 text-label text-ink-secondary">{question}</p>
          <AskReply label={question} placeholder={t("question.answerPlaceholder")} value={draft} onChange={setDraft}
            onSend={send} sending={state === "sending"} maxLength={MAX_CUSTOM_ANSWER} />
          {state === "failed" && <AskError>{t("ask.error")}</AskError>}
        </div>
      )}
    </div>
  );
}

export function AnsweredQuestion({ question, answer, letter, color, own, byVoice = false }: { question: string; answer: string; letter: string | null; color?: TakoColor; own: boolean; byVoice?: boolean }) {
  const fill = color ? GROK_BOT_FILLS[color].button : undefined;
  return (
    <div role="group" aria-label={t("question.aria.card")} data-ask-card="answered" className={cn("w-full max-w-[560px] px-4 pb-2 pt-3.5 text-start", ASK_CARD)}>
      <div className="min-w-0 break-words text-lead font-semibold text-ink/[0.56]"><bdi dir="auto">{question}</bdi></div>
      <div className="-mx-2 mt-3 flex min-h-10 items-center gap-2.5 p-2">
        <ChoiceLetter letter={letter} fill={fill ?? "var(--color-ink)"} />
        <span className="sr-only">{t(own ? "ask.settled.answered" : "ask.settled.chose")} </span>
        <span dir="auto" className="min-w-0 flex-1 break-words text-body text-ink [unicode-bidi:plaintext]">{answer}</span>
        {byVoice && <span data-answered-by-voice="" className="relative top-px flex shrink-0 items-center gap-[5px] text-small text-ink-secondary"><Mic size={12} aria-hidden="true" />{t("call.answeredByVoice")}</span>}
      </div>
    </div>
  );
}

function SettledQuestion({ card, questions, asker }: { card: NonNullable<Message["card"]>; questions: readonly AskQuestion[]; asker?: Asker }) {
  const [open, setOpen] = useState(false);
  if (card.stopped) return <AskSettledLine tone="stopped" ariaLabel={t("question.aria.card")}>{t("ask.settled.stopped")}</AskSettledLine>;
  const answer = card.answeredText ?? (card.answered === "answer" ? null : undefined);
  if (card.expired || (card.dismissed && !card.answeredText && questions.some((question) => question.options.length))) {
    const asked = questions.map((question) => [question.question, [...question.options.map((option) => option.label), ...(question.options.length ? [t("question.somethingElse")] : [])].join(" · ")].filter(Boolean).join("\n")).join("\n\n");
    const opens = { opens: { kind: "text" as const, text: asked }, arrow: true };
    return <EventRow botId="" data-question-ran-out="" line={asker ? namingBots("chat.line.noAnswer", [{ name: asker.name }], opens) : { icon: { kind: "glyph", name: "clock" }, words: t("chat.line.noAnswer", { name: t("approval.someone") }), ring: false, tone: "quiet", ...opens }} />;
  }
  if (answer === undefined || card.answered === "unavailable" || card.dismissed && !card.answeredText) {
    return <AskSettledLine tone="closed" ariaLabel={t("question.aria.card")}>{t("question.status.closed")}</AskSettledLine>;
  }
  const line = settledQuestionLine(questions, answer);
  const full = answer ? answerWithoutPreamble(answer) : "";
  const choices = questions.length === 1 ? questions[0]!.options.map((option) => option.label) : [];
  const many = questions.length > 1;
  if (!many && line.value && !questions[0]!.multiSelect) {
    const at = choices.indexOf(line.value);
    return <AnsweredQuestion question={questions[0]!.question} answer={line.value} letter={choiceLetter(at < 0 ? choices.length : at)} color={asker?.color} own={at < 0} byVoice={card.answeredBy?.via === "call"} />;
  }
  return (
    <AskSettledLine
      ariaLabel={t("question.aria.card")}
      action={many && full ? (
        <TextButton aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {open ? t("question.hideDetails") : t("question.details")}
        </TextButton>
      ) : undefined}
      detail={open && full && (
        <div dir="auto" className="ms-[22px] mt-1.5 whitespace-pre-wrap break-words rounded-xl bg-ink/[0.045] px-3 py-2 text-label leading-5 text-ink-secondary">
          {full}
        </div>
      )}
    >
      {many || !line.value ? <span>{line.label}{line.value && <span className="text-ink-secondary"> · {line.value}</span>}</span> : settledAnswer(line.value, choices)}
    </AskSettledLine>
  );
}

function answerFailure(reason: string): string {
  return reason === t("ask.unavailable") ? reason : t("ask.error");
}
