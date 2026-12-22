import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";

export function whyUnread(bot: Bot | undefined, reason: string): string {
  return bot?.deviceOffline ? t("otherDevice.offline.row", { device: bot.device?.name ?? "" }) : reason;
}
