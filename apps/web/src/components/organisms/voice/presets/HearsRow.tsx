import type { PresetParts, VoiceParts, WirePreset } from "../../../../../../../packages/shared/voice-presets";
import { ListedPartRow } from "./ListedPartRow";
import { ListeningOrSpeakingRow, type AddKey } from "./PartRow";
import { sizeOfTheModelItStillDownloads } from "./part-list";

export type MixOnTheWire = WirePreset & { parts: Exclude<PresetParts, { live: unknown }> };

export const isOwn = (preset: WirePreset): boolean => preset.name !== undefined;

export function HearsRow({ preset, offers, onAddKey }: { preset: MixOnTheWire; offers: VoiceParts["hears"] | undefined; onAddKey?: AddKey }) {
  if (isOwn(preset) && offers) return <ListedPartRow part="hears" preset={preset} offers={offers} onAddKey={onAddKey} />;
  const { parts: { hears }, models, needs } = preset;
  return (
    <ListeningOrSpeakingRow part="hears" from={hears.from} name={models.hears} onAddKey={onAddKey}
      size={sizeOfTheModelItStillDownloads(preset, "hears", offers)}
      keyMissing={needs.some((need) => need.kind === "key" && need.service === hears.from)}
      cannotRunHere={hears.from === "local" && needs.some((need) => need.kind === "cannot-run")} />
  );
}
