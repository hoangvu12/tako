import { useEffect, useRef } from "react";

import type { Voice } from "../../../../../../../packages/shared/voice-services";
import { Check } from "@/icons/index";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { IconButton } from "@/components/atoms/IconButton";
import { RadioGroup, RadioRow } from "@/components/atoms/Radio";
import { canBeHeard, type HeardVoice, SampleMark, useVoiceSample } from "./voice-sample";

const ROW = 48;
const GAP = 4;
const STEP_IN_A_DRAWER = 58;
const ROWS_ABOVE_THE_PICKED = 2;

const AFTER_THE_LANGUAGE = ", ";
export const isNamedByLanguage = ({ name, line, languages }: Voice): boolean => line === undefined && languages !== undefined && name.includes(AFTER_THE_LANGUAGE);

function twoLinesOf(voice: Voice): readonly [name: string, line?: string] {
  if (!isNamedByLanguage(voice)) return [voice.name, voice.line];
  const at = voice.name.indexOf(AFTER_THE_LANGUAGE);
  return [voice.name.slice(0, at), voice.name.slice(at + AFTER_THE_LANGUAGE.length)];
}

const baseOf = (language: string) => language.split("-")[0];
const inOrder = new Intl.Collator("en", { numeric: true });
const byName = (one: Voice, other: Voice) => inOrder.compare(one.name, other.name);

export function inReadingOrder<Listed extends Voice>(voices: readonly Listed[]): readonly Listed[] {
  if (!voices.every(isNamedByLanguage)) return voices;
  const spoken = baseOf(activeLocale()), isInMine = ({ languages }: Listed) => languages!.some((one) => baseOf(one) === spoken), languageOf = (voice: Listed) => twoLinesOf(voice)[0];
  const languages = new Set([...voices.filter(isInMine), ...voices.filter((voice) => !isInMine(voice)).sort(byName)].map(languageOf));
  return [...languages].flatMap((language) => voices.filter((voice) => languageOf(voice) === language).sort(byName));
}

export const gridHeight = (voiceCount: number, columns: number, maxRows: number): number =>
  Math.max(1, Math.min(maxRows, Math.ceil(voiceCount / columns))) * (ROW + GAP) - GAP;

export function VoiceGrid({ voices, value, columns, height, onPick }: {
  voices: readonly HeardVoice[];
  value: string | undefined;
  columns: 1 | 2 | 3;
  height?: number;
  onPick: (voice: Voice) => void;
}) {
  const { phaseOf, press } = useVoiceSample();
  const rows = Math.ceil(voices.length / columns);
  const cut = height !== undefined && rows * (ROW + GAP) - GAP > height;
  const someHaveSamples = voices.some(canBeHeard);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = Math.floor(voices.findIndex(({ id }) => id === value) / columns), step = columns === 1 ? STEP_IN_A_DRAWER : ROW + GAP;
    const isBelow = (row + 1) * step - GAP > (height ?? list.current!.clientHeight);
    if (isBelow) list.current!.scrollTop = (row - ROWS_ABOVE_THE_PICKED) * step;
  }, []);
  return (
    <div
      ref={list}
      data-voice-grid=""
      className={cn("grid auto-rows-[48px] content-start gap-1 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        columns === 3 ? "grid-cols-3" : columns === 2 ? "grid-cols-2" : "min-h-0 flex-1 auto-rows-[56px] grid-cols-1 gap-0.5 px-4 pb-(--window-end)",
        cut && "[mask-image:linear-gradient(to_bottom,black_calc(100%-10px),transparent)]")}
      style={{ height }}
    >
      <RadioGroup label={t("voice.bot.voice")} chooses="on-press" value={value ?? null} onValueChange={(id) => onPick(voices.find((voice) => voice.id === id)!)} className="contents">
        {voices.map((voice) => {
          const on = voice.id === value;
          const phase = phaseOf(voice), [name, about] = twoLinesOf(voice), line = phase === "failed" ? t("voice.sampleFailedShort") : about;
          return (
            <div key={voice.id} data-voice={voice.id} className={cn("relative flex min-w-0 items-center", columns === 1 ? "h-14 gap-3 bg-menu px-4 first:rounded-t-[16px] last:rounded-b-[16px]" : cn("h-12 gap-2.5 rounded-xl ps-2.5 pe-2", on ? "bg-ink/10" : "bg-ink/4 hover:bg-ink/7"))}>
              <RadioRow value={voice.id} onClick={() => { if (on) onPick(voice); }} className="min-w-0 flex-1 after:absolute after:inset-0 after:rounded-xl">
                <span className="flex items-center gap-1.5 text-[13px] font-medium leading-[18px] text-ink drawer:text-[16px] drawer:leading-[22px]">
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  {on && columns > 1 && <Check size={13} aria-hidden="true" className="shrink-0" />}
                </span>
                {line && <span className="block truncate text-[12px] leading-4 text-ink-secondary drawer:text-body">{line}</span>}
              </RadioRow>
              {on && columns === 1 && <Check size={20} aria-hidden="true" className="shrink-0 text-accent-text" />}
              {!canBeHeard(voice) && someHaveSamples && <span aria-hidden="true" data-voice-no-sample="" className={cn("shrink-0", columns === 1 ? "size-9" : "size-7")} />}
              {canBeHeard(voice) && (
                <IconButton size={columns === 1 ? "card" : "row"} look={phase === "playing" ? "primary" : "filled"} label={t("voice.settings.hear", { voice: voice.name })} pressed={phase === "playing"} busy={phase === "waiting"} onClick={() => press(voice)}>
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
