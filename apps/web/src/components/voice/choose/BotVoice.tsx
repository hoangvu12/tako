import { useState } from "react";

import { VOICE_LANGUAGES } from "../../../../../../packages/shared/voice-chat";
import type { SpeedChoice, Voice } from "../../../../../../packages/shared/voice-services";
import { ChevronDown, Pause, Play } from "../../../icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import { speaks, useLocalVoice, useServiceVoices, useVoiceServices, type CallChoice } from "./services";
import { SpeedSlider } from "./SpeedSlider";
import { gridHeight, useVoiceSample, VoiceGrid } from "./VoiceGrid";

const NORMAL_ONLY: SpeedChoice = { kind: "stops", stops: [1] };

export interface OwnVoice {
  offered: readonly Voice[];
  inUse: Voice;
  patchFor(voice: Voice): Pick<Bot, "voices">;
}

export interface BotVoice {
  service: CallChoice;
  speeds: SpeedChoice;
  speed: number;
  language: string;
  own: OwnVoice | null;
}

export function useBotVoice(bot: Bot): BotVoice | null {
  const service = useStore().state.config?.voice?.callService ?? null;
  const statuses = useVoiceServices();
  const local = useLocalVoice();
  const keyed = service === "local" ? null : service;
  const list = useServiceVoices(keyed);
  if (!service) return null;
  const language = bot.voiceLanguage ?? "auto";
  const offered = list && "voices" in list ? list.voices.filter((voice) => speaks(voice, language)) : [];
  const inUse = keyed ? offered.find((voice) => voice.id === bot.voices?.[keyed]) ?? offered[0] : undefined;
  return {
    service,
    speeds: (service === "local" ? local?.speeds : statuses?.find((status) => status.id === service)?.speeds) ?? NORMAL_ONLY,
    speed: Number(bot.voiceSpeed ?? 1),
    language,
    own: keyed && inUse ? { offered, inUse, patchFor: (voice) => ({ voices: { ...bot.voices, [keyed]: voice.id } }) } : null,
  };
}

export const botColor = (bot: Pick<Bot, "color">): string => `var(--identity-${bot.color ?? "green"})`;

export const languageOptions = (): Array<{ value: string; label: string }> =>
  VOICE_LANGUAGES.map(([code, name]) => ({ value: code, label: code === "auto" ? t("voice.bot.autoDetect") : name }));

export function BotSpeed({ bot, voice, onChange, className }: { bot: Bot; voice: BotVoice; onChange: (speed: number) => void; className?: string }) {
  return <SpeedSlider choice={voice.speeds} speed={voice.speed} color={botColor(bot)} label={t("voice.bot.speed")} onChange={onChange} className={className} />;
}

export function BotVoicePicker({ own, onPick }: { own: OwnVoice; onPick: (voice: Voice) => void }) {
  const [open, setOpen] = useState(false);
  const { playing, toggle } = useVoiceSample();
  const { inUse, offered } = own;
  const sounding = playing === inUse.id;
  return (
    <>
      <span className="flex shrink-0 items-center gap-2">
        {inUse.sampleUrl && (
          <button type="button" data-voice-hear="" aria-pressed={sounding} onClick={() => toggle(inUse)}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-ink/8 ps-2.5 pe-3 text-[13px] leading-[18px] text-ink outline-none hover:bg-ink/12 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus">
            {sounding ? <Pause size={11} fill="currentColor" aria-hidden="true" /> : <Play size={11} fill="currentColor" aria-hidden="true" />}
            {t("voice.bot.hear")}
          </button>
        )}
        <button type="button" data-voice-open="" aria-expanded={open} onClick={() => setOpen(!open)}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-ink/8 ps-3 pe-2.5 text-[13px] leading-[18px] text-ink outline-none hover:bg-ink/12 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus aria-expanded:bg-ink/16">
          {inUse.name}<ChevronDown size={12} aria-hidden="true" className={cn("text-ink-secondary", open && "rotate-180")} />
        </button>
      </span>
      {open && (
        <div data-voice-panel="" className="basis-full pt-1.5 pb-1">
          <VoiceGrid voices={offered} value={inUse.id} columns={3} height={gridHeight(offered.length, 3, 10)} onPick={(next) => { onPick(next); setOpen(false); }} />
        </div>
      )}
    </>
  );
}
