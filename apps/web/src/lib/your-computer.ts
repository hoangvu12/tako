import { t } from "./i18n";
import type { OptionCardData } from "../../../../packages/shared/wire";

export function yourComputerAsk(card: Pick<OptionCardData, "computer"> | undefined, name: string): { line: string; detail: string } | undefined {
  return card?.computer && { line: t("approval.computer.line", { name, computer: card.computer.name }), detail: t("approval.computer.detail") };
}
