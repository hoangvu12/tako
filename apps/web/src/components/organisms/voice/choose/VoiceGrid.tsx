import { useEffect, useRef } from "react";

import type { Voice } from "../../../../../../../packages/shared/voice-services";
import { Check } from "@/icons/index";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { IconButton } from "@/components/atoms/IconButton";
import { RadioGroup, RadioRow } from "@/components/atoms/Radio";
import { canBeHeard, type HeardVoice, SampleMark, useVoiceSample } from "./voice-sample";

const ROW = 48;
const GAP = 4;
const ROWS_ABOVE_THE_PICKED = 2;

export const gridHeight = (voiceCount: number, columns: number, maxRows: number): number =>
  Math.max(1, Math.min(maxRows, Math.ceil(voiceCount / columns))) * (ROW + GAP) - GAP;

export function VoiceGrid({ voices, value, columns, height, onPick }: {
  voices: readonly HeardVoice[];
  value: string | undefined;
  columns: 2 | 3;
  height: number;
  onPick: (voice: Voice) => void;
}) {
  const { phaseOf, press } = useVoiceSample();
  const rows = Math.ceil(voices.length / columns);
  const cut = rows * (ROW + GAP) - GAP > height;
  const someHaveSamples = voices.some(canBeHeard);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = Math.floor(voices.findIndex(({ id }) => id === value) / columns);
    const fitsWithoutScrolling = (row + 1) * (ROW + GAP) - GAP <= height;
    if (!fitsWithoutScrolling) list.current!.scrollTop = (row - ROWS_ABOVE_THE_PICKED) * (ROW + GAP);
  }, []);
  return (
    <div
      ref={list}
      data-voice-grid=""
      className={cn("grid auto-rows-[48px] content-start gap-1 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        columns === 3 ? "grid-cols-3" : "grid-cols-2",
        cut && "[mask-image:linear-gradient(to_bottom,black_calc(100%-10px),transparent)]")}
      style={{ height }}
    >
      <RadioGroup label={t("voice.bot.voice")} chooses="on-press" value={value ?? null} onValueChange={(id) => onPick(voices.find((voice) => voice.id === id)!)} className="contents">
        {voices.map((voice) => {
          const on = voice.id === value;
          const phase = phaseOf(voice), line = phase === "failed" ? t("voice.sampleFailedShort") : voice.line;
          return (
            <div key={voice.id} data-voice={voice.id} className={cn("relative flex h-12 min-w-0 items-center gap-2.5 rounded-xl ps-2.5 pe-2", on ? "bg-ink/10" : "bg-ink/4 hover:bg-ink/7")}>
              <RadioRow value={voice.id} onClick={() => { if (on) onPick(voice); }} className="min-w-0 flex-1 after:absolute after:inset-0 after:rounded-xl">
                <span className="flex items-center gap-1.5 text-[13px] font-medium leading-[18px] text-ink">
                  <span className="min-w-0 flex-1 truncate">{voice.name}</span>
                  {on && <Check size={13} aria-hidden="true" className="shrink-0" />}
                </span>
                {line && <span className="block truncate text-[12px] leading-4 text-ink-secondary">{line}</span>}
              </RadioRow>
              {!canBeHeard(voice) && someHaveSamples && <span aria-hidden="true" data-voice-no-sample="" className="size-7 shrink-0" />}
              {canBeHeard(voice) && (
                <IconButton size="row" look={phase === "playing" ? "primary" : "filled"} label={t("voice.settings.hear", { voice: voice.name })} pressed={phase === "playing"} busy={phase === "waiting"} onClick={() => press(voice)}>
                  <SampleMark phase={phase} />
                </IconButton>
              )}
            </div>
          );
        })}
      </RadioGroup>
    </div>
  );
}
