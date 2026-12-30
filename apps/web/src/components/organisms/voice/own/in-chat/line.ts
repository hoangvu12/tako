import type { OwnVoiceCard } from "../../../../../../../../packages/shared/own-voices";
import { t } from "@/lib/i18n";
import { failedBecause } from "../refusals";

export function lineOfVoiceCard(card: OwnVoiceCard): string {
  if (card.show === "result") return t("voice.own.ready");
  const { ended, making } = card;
  if (!ended) return making === undefined ? t("voice.own.makeOne") : t("voice.own.makingName", { name: making });
  return ended.as === "made" ? t("voice.own.ready") : ended.as === "failed" ? failedBecause(ended.why) : t("approval.status.cancelled");
}
