import type { WidgetOther, WidgetValues } from "../../../../../../packages/shared/widget";

export interface Answers {
  values: WidgetValues;
  other: WidgetOther;
}

const UNTOUCHED: Answers = { values: {}, other: {} };
const unsent = new Map<string, Answers>();

export const unsentAnswers = (card: string): Answers => unsent.get(card) ?? UNTOUCHED;
export function keepUnsent(card: string, answers: Answers): void {
  if (answers !== UNTOUCHED) unsent.set(card, answers);
}
export const forgetUnsent = (card: string): boolean => unsent.delete(card);
