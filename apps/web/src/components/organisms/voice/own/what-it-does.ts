import type { ModelForWork, OwnVoiceWork } from "../../../../../../../packages/shared/own-voices";
import { t } from "@/lib/i18n";
import { downloadedSoFar } from "../choose/services";

type UnderWay = Extract<OwnVoiceWork["state"], { phase: "downloading" | "working" }>;

export const isUnderWayInTako = (state: OwnVoiceWork["state"]): state is UnderWay => state.phase === "downloading" || state.phase === "working";
export const shareDone = (state: UnderWay): number => (state.phase === "downloading" ? state.received / (state.bytes || 1) : state.done);

export function whatItDoes(state: UnderWay, model: ModelForWork | undefined): string {
  if (state.phase === "downloading") return t("voice.own.downloading", { progress: downloadedSoFar(state.received, state.bytes) });
  if (state.step === "finding-the-best-part") return t("voice.own.findingPart");
  if (state.step === "comparing") return t("voice.own.comparing");
  if (state.step === "making") return t("voice.own.copying", { model: model?.name ?? "" });
  const writes = model?.dictation;
  return writes && "name" in writes ? t("voice.own.writingDown", { model: writes.name }) : t("voice.own.writingWords");
}

export function whatItDoesInShort(state: UnderWay, model: ModelForWork | undefined): string {
  if (state.phase === "downloading") return t("voice.own.downloadingShort", { progress: downloadedSoFar(state.received, state.bytes) });
  return state.step === "making" ? t("voice.own.copyingShort") : whatItDoes(state, model);
}
