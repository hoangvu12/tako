import { useEffect, useState } from "react";
import { ArrowUp, X } from "@/icons";
import { formatQuestionAnswers, MAX_CUSTOM_ANSWER, type AskQuestion } from "../../../../../../packages/shared/ask-question";
import type { InboxRow } from "../../../../../../packages/shared/inbox";
import { t } from "@/lib/i18n";
import type { CardResponse } from "@/lib/card-answer";
import { useAnswerWords } from "@/state/inbox";
import { IconButton } from "@/components/atoms/IconButton";
import { BareTextArea } from "@/components/atoms/BareField";
import { CheckboxMark, CheckboxRow } from "@/components/atoms/Checkbox";
import { RadioGroup, RadioMark, RadioRow } from "@/components/atoms/Radio";
import { recommendedOf } from "./inbox-answer";
import { closeResponse } from "./inbox-view";

const KEYED_CHOICES = 9;
const OPTION = "flex w-full items-start gap-2.5 rounded-[12px] bg-fill px-3 py-2.5 ready:hover:bg-fill-hover data-checked:bg-fill-hover";

export function questionResponse(row: InboxRow, question: AskQuestion, picked: readonly string[], note: string): CardResponse | null {
  const words = note.trim();
  if (!picked.length && !words) return null;
  if (row.card?.questionRequest) {
    const message = formatQuestionAnswers([question], [[...picked, ...(words ? [words] : [])]]);
    return message ? { behavior: "answer", message } : null;
  }
  const chosen = picked.join(", ");
  return { behavior: "answer", message: chosen && words ? `${chosen}\n\n${words}` : chosen || words };
}

const editable = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export function InboxQuestionAnswer({ row, question, onAnswer }: {
  row: InboxRow;
  question: AskQuestion;
  onAnswer(response: CardResponse, note: string): void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useAnswerWords(row.id);
  const multi = question.multiSelect === true;
  const freeText = question.custom !== false;
  const response = questionResponse(row, question, picked, note);

  const toggle = (label: string) => {
    setPicked((now) => (now.includes(label) ? now.filter((one) => one !== label) : multi ? [...now, label] : [label]));
  };
  const send = (answer: CardResponse | null = response) => {
    if (answer) onAnswer(answer, note);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || editable(event.target)) return;
      const index = Number(event.key) - 1;
      const option = Number.isInteger(index) && index >= 0 && index < KEYED_CHOICES ? question.options[index] : undefined;
      if (!option) return;
      event.preventDefault();
      toggle(option.label);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  return (
    <div data-inbox-answer="question" className="rounded-2xl bg-ink/[0.03] p-2 ring-[0.5px] ring-transparent">
      {question.options.length > 0 && (
        <div className="flex items-start gap-1">
          {multi ? (
            <div role="group" aria-label={question.question} className="min-w-0 flex-1 space-y-1.5">
              {question.options.map((option, index) => {
                const on = picked.includes(option.label);
                return (
                  <CheckboxRow key={option.label} data-inbox-option={recommendedOf(option.label).label} checked={on} onCheckedChange={() => toggle(option.label)} className={OPTION}>
                    <span className="flex h-5 items-center"><CheckboxMark checked={on} /></span>
                    <OptionWords option={option} index={index} />
                  </CheckboxRow>
                );
              })}
            </div>
          ) : (
            <RadioGroup label={question.question} value={picked[0] ?? null} onValueChange={(label) => setPicked([label])} className="min-w-0 flex-1 space-y-1.5">
              {question.options.map((option, index) => {
                const on = picked.includes(option.label);
                return (
                  <RadioRow key={option.label} data-inbox-option={recommendedOf(option.label).label} value={option.label} onClick={() => { if (on) setPicked([]); }} className={OPTION}>
                    <span className="flex h-5 items-center"><RadioMark chosen={on} /></span>
                    <OptionWords option={option} index={index} />
                  </RadioRow>
                );
              })}
            </RadioGroup>
          )}
          <IconButton size="row" label={t("inbox.action.closeQuestion")} data-inbox-action="close" onClick={() => send(closeResponse(row))}><X size={15} /></IconButton>
        </div>
      )}
      <form className="mt-1 flex items-end gap-2 px-1.5" onSubmit={(event) => { event.preventDefault(); send(); }}>
        {freeText ? (
          <BareTextArea dir="auto" rows={1} value={note} maxLength={MAX_CUSTOM_ANSWER}
            aria-label={question.options.length ? t("inbox.note") : question.question}
            placeholder={question.options.length ? t("inbox.note") : t("question.answerPlaceholder")}
            onValueChange={setNote}
            onSubmit={() => send()} submitsWith="enter"
            className="max-h-32 min-h-9 flex-1 py-2 text-label" />
        ) : <span className="flex-1" />}
        <IconButton type="submit" look="primary" label={t("chat.send")} data-inbox-send disabled={!response}><ArrowUp size={16} strokeWidth={2.4} /></IconButton>
      </form>
    </div>
  );
}

function OptionWords({ option, index }: { option: AskQuestion["options"][number]; index: number }) {
  const { label, recommended } = recommendedOf(option.label);
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-label font-medium leading-5 text-ink">{label}</span>
        {recommended && (
          <span data-inbox-recommended className="mt-0.5 inline-flex items-center gap-1 rounded-square bg-fill px-1.5 py-px text-note font-medium text-ink-secondary">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-warning" />{t("inbox.recommended")}
          </span>
        )}
        {option.description && <span className="mt-0.5 block text-small text-ink-secondary">{option.description}</span>}
      </span>
      {index < KEYED_CHOICES && <span aria-hidden="true" className="shrink-0 text-note tabular-nums text-ink-tertiary">{index + 1}</span>}
    </>
  );
}
