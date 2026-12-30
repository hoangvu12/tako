import { useState } from "react";

import type { Part, Recording } from "../../../../../../../packages/shared/own-voices";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { BESIDE_A_FIELD } from "@/components/atoms/field-look";
import { IconButton } from "@/components/atoms/IconButton";
import { BareSlider } from "@/components/atoms/Slider";
import { clock } from "@/components/organisms/voice/VoiceNoteBubble";
import { PlayerMark } from "./MiniPlayer";
import type { Player } from "./player";
import { Wave } from "./Wave";

const PART = "part";
const STEP_SECONDS = 0.1;

export function PartOfTheRecording({ recording, part, soundOf, player, onPart }: { recording: Recording; part: Part; soundOf(part: Part): string; player: Player; onPart(part: Part): void }) {
  const [from, setFrom] = useState(part.from);
  const seconds = part.to - part.from, latest = Math.max(0, recording.seconds - seconds), shown = { from, to: from + seconds };
  const isPlaying = player.of(PART)?.phase === "playing";
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2.5">
        <IconButton look="filled" label={t(isPlaying ? "uiCard.media.pause" : "voice.own.playPart")} busy={player.of(PART)?.phase === "waiting"} onClick={() => player.toggle(PART, soundOf(shown), seconds)}><PlayerMark isPlaying={isPlaying} size={13} /></IconButton>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-label font-medium text-ink drawer:text-lead">{recording.name}</span>
          <span className="text-small text-ink-secondary drawer:text-body">{t("voice.own.long", { time: clock(recording.seconds) })}</span>
        </span>
      </div>
      <BareSlider label={t("voice.own.part")} value={from} max={latest || STEP_SECONDS} step={STEP_SECONDS} disabled={latest === 0} valueText={(at) => `${clock(at)} – ${clock(at + seconds)}`}
        onValueChange={(at) => { player.stop(); setFrom(at); }} onRelease={(at) => onPart({ from: at, to: at + seconds })}>
        <span data-voice-own-part="" className="relative block rounded-field bg-fill px-3">
          <Wave size="part" levels={recording.bars} from={from / recording.seconds} to={shown.to / recording.seconds} />
          <span aria-hidden="true" className="absolute inset-y-0 rounded-field border-2 border-ink" style={{ insetInlineStart: `${(from / recording.seconds) * 100}%`, width: `${(seconds / recording.seconds) * 100}%` }} />
        </span>
      </BareSlider>
      <span className={cn(BESIDE_A_FIELD, "text-label text-ink-secondary drawer:text-body")}>{t(latest === 0 ? "voice.own.usesAll" : "voice.own.usesThese", { seconds: String(Math.round(seconds)) })}</span>
    </div>
  );
}
