import type { VoiceParts } from "../../../../../../../packages/shared/voice-presets";
import { ModelRow } from "@/components/organisms/voice/choose/ModelRow";
import { ServiceLogo } from "@/components/organisms/voice/choose/ServiceLogo";
import { isOwn, type MixOnTheWire } from "./HearsRow";
import { ListedPartRow } from "./ListedPartRow";
import { ListeningOrSpeakingRow, PartRow, partTitle, type AddKey } from "./PartRow";
import { sizeOfTheModelItStillDownloads } from "./part-list";

export function SpeaksRow({ preset, offers, picksItsVoiceModel, onAddKey }: {
  preset: MixOnTheWire;
  offers: VoiceParts["speaks"] | undefined;
  picksItsVoiceModel: "elevenlabs" | null;
  onAddKey?: AddKey;
}) {
  if (picksItsVoiceModel) {
    return <ModelRow id={picksItsVoiceModel} use="voice" title={partTitle("speaks")} mark={<ServiceLogo id={picksItsVoiceModel} size={14} />} row={({ subtitle, warning, children }) => <PartRow part="speaks" subtitle={subtitle} warning={warning}>{children}</PartRow>} />;
  }
  if (isOwn(preset) && offers) return <ListedPartRow part="speaks" preset={preset} offers={offers} onAddKey={onAddKey} />;
  const { parts: { speaks }, models, needs } = preset;
  return (
    <ListeningOrSpeakingRow part="speaks" from={speaks.from} name={models.speaks} onAddKey={onAddKey}
      size={sizeOfTheModelItStillDownloads(preset, "speaks", offers)}
      keyMissing={needs.some((need) => need.kind === "key" && need.service === speaks.from)}
      cannotRunHere={speaks.from === "local" && needs.some((need) => need.kind === "cannot-run")} />
  );
}
