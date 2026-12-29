import { forwardedAndNote } from "../../packages/shared/forwarded.ts";
import { uiCardWords } from "../../packages/shared/ui-card.ts";
import type { Message } from "./store.ts";

export function searchedText(message: Message): string | null {
  if (message.forwarded) return forwardedAndNote(message);
  if (message.ui?.components.length) return uiCardWords(message.ui);
  if (message.card?.requestType === "question") {
    const { questionRequest, subtitle, options } = message.card;
    if (!questionRequest) return [subtitle, ...(options ?? [])].join("\n");
    const { questions } = questionRequest;
    return questions.flatMap(({ header, question, options }) => [questions.length > 1 && header, question, ...options.flatMap(({ label, description }) => [label, description])]).filter(Boolean).join("\n");
  }
  return message.text ?? null;
}
