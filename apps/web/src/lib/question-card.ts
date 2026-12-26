import type { Message } from "@/state/store";

export const isQuestionCard = (card: Message["card"]): boolean =>
  Boolean(card?.requestId && !card.tool && (card.requestType === "question" || card.questionRequest));
