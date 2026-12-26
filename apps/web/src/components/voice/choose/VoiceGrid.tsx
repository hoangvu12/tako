import { useEffect, useSyncExternalStore } from "react";

import type { Voice } from "../../../../../../packages/shared/voice-services";
import { Check, Pause, Play } from "../../../icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { moveBetweenRadios } from "./radio-keys";

let sounding: HTMLAudioElement | null = null;
let playingVoice: string | null = null;
const samplePlayers = new Set<() => void>();

function stopSample(): void {
  sounding?.pause();
  sounding = null;
  playingVoice = null;
  for (const changed of samplePlayers) changed();
}

function toggleSample(voice: Voice): void {
  const same = playingVoice === voice.id;
  stopSample();
  if (same) return;
  const sound = new Audio(voice.sampleUrl);
  const over = () => { if (sounding === sound) stopSample(); };
  sound.onended = over;
  sound.onerror = over;
  sounding = sound;
  playingVoice = voice.id;
  for (const changed of samplePlayers) changed();
  void sound.play().catch(over);
}

function watchSample(changed: () => void): () => void {
  samplePlayers.add(changed);
  return () => samplePlayers.delete(changed);
}

export function useVoiceSample(): { playing: string | null; toggle(voice: Voice): void } {
  const playing = useSyncExternalStore(watchSample, () => playingVoice, () => null);
  useEffect(() => stopSample, []);
  return { playing, toggle: toggleSample };
}

const ROW = 48;
const GAP = 4;

export const gridHeight = (voiceCount: number, columns: number, maxRows: number): number =>
  Math.max(1, Math.min(maxRows, Math.ceil(voiceCount / columns))) * (ROW + GAP) - GAP;

export function VoiceGrid({ voices, value, columns, height, onPick }: {
  voices: readonly Voice[];
  value: string;
  columns: 2 | 3;
  height: number;
  onPick: (voice: Voice) => void;
}) {
  const { playing, toggle } = useVoiceSample();
  const rows = Math.ceil(voices.length / columns);
  const cut = rows * (ROW + GAP) - GAP > height;
  const someHaveSamples = voices.some((voice) => voice.sampleUrl);
  return (
    <div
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
        const sounding = playing === voice.id;
        return (
          <div key={voice.id} data-voice={voice.id} className={cn("relative flex h-12 min-w-0 items-center gap-2.5 rounded-xl ps-2.5 pe-2", on ? "bg-ink/10" : "bg-ink/4 hover:bg-ink/7")}>
            <button type="button" role="radio" aria-checked={on} onClick={() => onPick(voice)}
              className="min-w-0 flex-1 cursor-pointer text-start outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus">
              <span className="block truncate text-[13px] font-medium leading-[18px] text-ink">{voice.name}</span>
              {voice.line && <span className="block truncate text-[12px] leading-4 text-ink-secondary">{voice.line}</span>}
            </button>
            {on && <Check size={13} aria-hidden="true" className="shrink-0 text-ink" />}
            {!voice.sampleUrl && someHaveSamples && <span aria-hidden="true" data-voice-no-sample="" className="size-7 shrink-0" />}
            {voice.sampleUrl && (
              <button type="button" aria-label={t("voice.settings.hear", { voice: voice.name })} aria-pressed={sounding} onClick={() => toggle(voice)}
                className={cn("relative flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus",
                  sounding ? "bg-ink text-app" : "bg-ink/8 text-ink-secondary hover:bg-ink/14 hover:text-ink")}>
                {sounding ? <Pause size={11} fill="currentColor" aria-hidden="true" /> : <Play size={11} fill="currentColor" aria-hidden="true" />}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
