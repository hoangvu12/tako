import { t } from "./i18n";
import type { OptionCardData } from "../../../../packages/shared/wire";

export function yourComputerAsk(card: Pick<OptionCardData, "computer"> | undefined, name: string): { line: string; detail: string } | undefined {
  return card?.computer && { line: t("approval.computer.line", { name, computer: card.computer.name }), detail: t("approval.computer.detail") };
}

const ANSWERED = { always: "approval.computer.always", chat: "approval.computer.chat", deny: "approval.computer.denied" } as const;

export function computerAnswerLine(card: Pick<OptionCardData, "computer">, name: string): string | undefined {
  const { answer, name: computer } = card.computer ?? {};
  return answer && t(ANSWERED[answer], { name, computer: computer! });
}
