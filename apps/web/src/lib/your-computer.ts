import { t } from "./i18n";
import { yourComputerQuestion } from "../../../../packages/shared/your-computer";
import type { OptionCardData } from "../../../../packages/shared/wire";

/** The question before a bot uses the person's own computer, in their language; undefined for any other card. */
export function yourComputerAsk(card: Pick<OptionCardData, "yourComputer" | "computer"> | undefined, name: string): { line: string; detail: string } | undefined {
  if (card?.computer) return { line: t("approval.computer.line", { name, computer: card.computer.name }), detail: t("approval.computer.detail") };
  if (!card?.yourComputer) return undefined;
  const { key, params } = yourComputerQuestion(card.yourComputer);
  return { line: t(key, params), detail: t("approval.yourComputer.detail", { name }) };
}

const ANSWERED = { always: "approval.computer.always", chat: "approval.computer.chat", deny: "approval.computer.denied" } as const;

export function computerAnswerLine(card: Pick<OptionCardData, "computer">, name: string): string | undefined {
  const { answer, name: computer } = card.computer ?? {};
  return answer && t(ANSWERED[answer], { name, computer: computer! });
}
