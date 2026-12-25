import { t } from "./i18n";
import { APP_SETTINGS_TITLE, DEVICE_THREAD_CARD, TAKO_ACTION_CARD, TAKO_SETTINGS_CARD, RUN_COMMAND_TOOL } from "../../../../packages/shared/ask-first";
import { lowerFirst } from "./lower-first";
import type { OptionCardData } from "../../../../packages/shared/wire";

export function askFirstLine(card: Pick<OptionCardData, "tool" | "title"> | undefined, name: string): string | undefined {
  if (!card?.title) return undefined;
  if (card.tool === RUN_COMMAND_TOOL) return t("approval.deviceCommand.line", { name, device: card.title });
  if (card.tool === DEVICE_THREAD_CARD) return t("approval.deviceThread.line", { name, device: card.title });
  if (card.tool === TAKO_ACTION_CARD) return t("approval.takoAction.line", { name, action: lowerFirst(card.title) });
  if (card.tool !== TAKO_SETTINGS_CARD) return undefined;
  return card.title === APP_SETTINGS_TITLE ? t("approval.takoSettings.app", { name }) : t("approval.takoSettings.bot", { name, bot: card.title });
}
