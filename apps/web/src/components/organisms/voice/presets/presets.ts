import type { VoicePresets, WirePreset } from "../../../../../../../packages/shared/voice-presets";
import { t } from "@/lib/i18n";
import { useSavedPresets } from "@/state/server-data/voice";
import { downloadSize, serviceName, type ServiceId } from "@/components/organisms/voice/choose/services";

export const useVoicePresets = (): VoicePresets | null => useSavedPresets().value;

export const nameOf = (builtIn: WirePreset): string => ("live" in builtIn.parts ? t(`voice.presets.live.${builtIn.parts.live}`) : serviceName(serviceOf(builtIn)));

export function serviceOf(builtIn: WirePreset): ServiceId {
  return "live" in builtIn.parts ? builtIn.parts.live : builtIn.id === "computer" ? "local" : builtIn.id as ServiceId;
}

export function partsLine({ parts, models, needs }: WirePreset): string {
  if ("live" in parts) return t("voice.presets.oneModel");
  const hears = models.hears ?? serviceName(parts.hears.from), speaks = models.speaks ?? serviceName(parts.speaks.from);
  if (needs.some((need) => need.kind === "engine" && (need.why === "nothing-picked" || need.why === "none-signed-in"))) return t("voice.presets.partsNothingThinks", { hears, speaks });
  const thinks = models.thinks ?? (parts.thinks.by === "service" ? serviceName(parts.thinks.service) : undefined);
  return thinks ? t("voice.presets.parts", { hears, thinks, speaks }) : t("voice.presets.partsYourModel", { hears, speaks });
}

export function downloadOf({ needs }: WirePreset): string | null {
  const bytes = needs.reduce((sum, need) => (need.kind === "download" ? sum + need.bytes : sum), 0);
  return bytes ? t("voice.presets.toDownload", { size: downloadSize(bytes) }) : null;
}

export const hasItsKey = (builtIn: WirePreset): boolean => serviceOf(builtIn) !== "local" && !builtIn.needs.some((need) => need.kind === "key");
