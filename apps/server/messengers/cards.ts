import { formatQuestionAnswers, type AskQuestion } from "../../../packages/shared/ask-question.ts";
import { liveCardKind } from "../../../packages/shared/live-approval.ts";
import type { OptionCardData } from "../../../packages/shared/wire.ts";

export interface CardChoice { label: string; reply: { behavior: "allow" | "deny" | "answer"; message?: string } }

const MAX_CHOICES = 8;

/** Security: buttons only for the cards a Live call or a 👍 may answer (liveCardKind), and for an email the card
 * reads field by field, which goes out whole above its buttons; any other review, a purchase or a setup change waits for Takodachi. */
export function cardChoices(card: OptionCardData | undefined): CardChoice[] | null {
  const kind = liveCardKind(card);
  if (!card || !kind) return null;
  if (card.email) return [{ label: "Send", reply: { behavior: "allow" } }, { label: "Don't send", reply: { behavior: "deny" } }];
  if (kind === "review") return null;
  if (kind === "approval") return [{ label: "Allow", reply: { behavior: "allow" } }, { label: "Deny", reply: { behavior: "deny", message: "Denied by the user." } }];
  const questions = card.questionRequest?.questions;
  if (!questions) {
    return card.options.length && card.options.length <= MAX_CHOICES
      ? card.options.map((label) => ({ label, reply: { behavior: "answer", message: label } }))
      : null;
  }
  const only = questions.length === 1 && !questions[0]!.multiSelect ? questions[0]! : null;
  if (!only?.options.length || only.options.length > MAX_CHOICES) return null;
  return only.options.map((option) => ({ label: option.label, reply: { behavior: "answer", message: formatQuestionAnswers(questions, [[option.label]]) } }));
}

export function cardText(card: OptionCardData): string {
  return [card.title, card.subtitle].map((part) => part?.trim()).filter(Boolean).join("\n\n") || "Takodachi is waiting for your answer.";
}

const ANSWER_EACH = "Answer each on its own line, by number or in your own words.";

const askedIn = (card: OptionCardData): AskQuestion[] => card.questionRequest?.questions
  ?? [{ question: card.subtitle || card.title, options: card.options.map((label) => ({ label })) }];

const numbered = (question: AskQuestion): string => [question.question,
  ...question.options.map((option, index) => `${index + 1}. ${option.label}${option.description ? `: ${option.description}` : ""}`),
  ...(question.multiSelect ? ["Several can apply."] : [])].join("\n");

export function questionText(card: OptionCardData): string {
  const questions = askedIn(card);
  const how = questions.length > 1 ? ANSWER_EACH : questions[0]!.options.length ? "Answer with a number or in your own words." : "";
  return [...questions.map(numbered), how].filter(Boolean).join("\n\n");
}

function picked(question: AskQuestion, reply: string): string[] {
  const numbers = /^\s*\d{1,2}(?:\s*(?:,|\s|&|and)\s*\d{1,2})*[\s.)]*$/i.test(reply) ? reply.match(/\d+/g)!.map(Number) : [];
  const labels = numbers.map((number) => question.options[number - 1]?.label);
  return labels.length && labels.every((label) => label !== undefined) && (question.multiSelect || labels.length === 1) ? labels as string[] : [reply.trim()];
}

const answerLines = (reply: string): string[] => reply.split(/\n+/).filter((line) => line.trim());

export function whyUnfit(card: OptionCardData, reply: string): string | null {
  const { length } = askedIn(card);
  return length > 1 && answerLines(reply).length !== length ? `I asked ${length} things. ${ANSWER_EACH}` : null;
}

export function writtenAnswer(card: OptionCardData, reply: string): string | null {
  const questions = askedIn(card), lines = answerLines(reply);
  const answers = questions.map((question, index) => picked(question, questions.length > 1 ? lines[index]! : reply));
  const fixed = questions.some((question, index) => (card.fixedOptions || question.custom === false) && answers[index]!.some((answer) => !question.options.some((option) => option.label === answer)));
  if (fixed) return null;
  return card.questionRequest ? formatQuestionAnswers(questions, answers) : answers[0]!.join(", ");
}
