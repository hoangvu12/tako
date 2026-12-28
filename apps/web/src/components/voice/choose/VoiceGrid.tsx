import { useLayoutEffect, useRef } from "react";

import type { Voice } from "../../../../../../packages/shared/voice-services";
import { Check } from "../../../icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { moveBetweenRadios } from "./radio-keys";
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
  useLayoutEffect(() => {
    const row = Math.floor(voices.findIndex(({ id }) => id === value) / columns);
    const fitsWithoutScrolling = (row + 1) * (ROW + GAP) - GAP <= height;
    if (!fitsWithoutScrolling) list.current!.scrollTop = (row - ROWS_ABOVE_THE_PICKED) * (ROW + GAP);
  }, []);
  return (
    <div
      ref={list}
      role="radiogroup"
      aria-label={t("voice.bot.voice")}
      data-voice-grid=""
      onKeyDown={moveBetweenRadios}
      className={cn("grid auto-rows-[48px] content-start gap-1 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        columns === 3 ? "grid-cols-3" : "grid-cols-2",
        cut && "[mask-image:linear-gradient(to_bottom,black_calc(100%-10px),transparent)]")}
      style={{ height }}
    >
      {voices.map((voice) => {
        const on = voice.id === value;
        const phase = phaseOf(voice), line = phase === "failed" ? t("voice.sampleFailedShort") : voice.line;
        return (
          <div key={voice.id} data-voice={voice.id} className={cn("relative flex h-12 min-w-0 items-center gap-2.5 rounded-xl ps-2.5 pe-2", on ? "bg-ink/10" : "bg-ink/4 hover:bg-ink/7")}>
            <button type="button" role="radio" aria-checked={on} onClick={() => onPick(voice)}
              className="min-w-0 flex-1 cursor-pointer text-start outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus">
              <span className="flex items-center gap-1.5 text-[13px] font-medium leading-[18px] text-ink">
                <span className="min-w-0 flex-1 truncate">{voice.name}</span>
                {on && <Check size={13} aria-hidden="true" className="shrink-0" />}
              </span>
              {line && <span className="block truncate text-[12px] leading-4 text-ink-secondary">{line}</span>}
            </button>
            {!canBeHeard(voice) && someHaveSamples && <span aria-hidden="true" data-voice-no-sample="" className="size-7 shrink-0" />}
            {canBeHeard(voice) && (
              <button type="button" aria-label={t("voice.settings.hear", { voice: voice.name })} aria-pressed={phase === "playing"} aria-busy={phase === "waiting"} onClick={() => press(voice)}
                className={cn("relative flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus",
                  phase === "playing" ? "bg-ink text-app" : "bg-ink/8 text-ink-secondary hover:bg-ink/14 hover:text-ink")}>
                <SampleMark phase={phase} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
