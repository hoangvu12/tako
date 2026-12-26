import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { VOICE_LANGUAGES } from "../../../../../../packages/shared/voice-chat";
import type { SpeedChoice, Voice } from "../../../../../../packages/shared/voice-services";
import { ChevronDown, Pause, Play } from "../../../icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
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

const LIST_GAP = 4;
const LIST_PADDING = 12;
const WINDOW_EDGE = 8;
const FEWEST_ROWS_SHOWN = 3;

const ROWS_IN_ROW = 4;
const NEXT_ROW_PEEK = 28;

interface ListPlace { top: number; left: number; width: number; gridHeight: number }

export function BotVoicePicker({ own, onPick }: { own: OwnVoice; onPick: (voice: Voice) => void }) {
  const [place, setPlace] = useState<ListPlace | "in-row" | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const { playing, toggle } = useVoiceSample();
  const { inUse, offered } = own;
  const sounding = playing === inUse.id;
  const open = place !== null;
  const inRow = phoneApp();
  const grid = (columns: 2 | 3, height: number) => <VoiceGrid voices={offered} value={inUse.id} columns={columns} height={height} onPick={(next) => { onPick(next); setPlace(null); opener.current!.focus({ preventScroll: true }); }} />;
  const layOverRowsBelow = () => {
    const card = opener.current!.closest("[data-panel-card-surface]")!.getBoundingClientRect();
    const top = opener.current!.closest("[data-panel-row]")!.getBoundingClientRect().bottom + LIST_GAP;
    const roomBelow = window.innerHeight - top - WINDOW_EDGE - 2 * LIST_PADDING;
    setPlace({ top, left: card.left, width: card.width, gridHeight: Math.min(gridHeight(offered.length, 3, 10), Math.max(gridHeight(offered.length, 3, FEWEST_ROWS_SHOWN), roomBelow)) });
  };
  const floating = open && place !== "in-row";
  useEffect(() => {
    if (!floating) return;
    const close = () => setPlace(null);
    const closeWhenOutside = (event: Event) => {
      const target = event.target as Node;
      if (!list.current?.contains(target) && !opener.current?.contains(target)) close();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    document.addEventListener("pointerdown", closeWhenOutside, true);
    document.addEventListener("scroll", closeWhenOutside, true);
    document.addEventListener("keydown", closeOnEscape, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", closeWhenOutside, true);
      document.removeEventListener("scroll", closeWhenOutside, true);
      document.removeEventListener("keydown", closeOnEscape, true);
      window.removeEventListener("resize", close);
    };
  }, [floating]);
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
        <button ref={opener} type="button" data-voice-open="" aria-expanded={open} onClick={() => (open ? setPlace(null) : inRow ? setPlace("in-row") : layOverRowsBelow())}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-ink/8 ps-3 pe-2.5 text-[13px] leading-[18px] text-ink outline-none hover:bg-ink/12 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus aria-expanded:bg-ink/16">
          {inUse.name}<ChevronDown size={12} aria-hidden="true" className={cn("text-ink-secondary", open && "rotate-180")} />
        </button>
      </span>
      {place === "in-row" && <div data-voice-panel="" className="basis-full pt-1.5">{grid(2, gridHeight(offered.length, 2, ROWS_IN_ROW) + (offered.length > 2 * ROWS_IN_ROW ? NEXT_ROW_PEEK : 0))}</div>}
      {place && place !== "in-row" && createPortal(
        <div ref={list} data-voice-panel="" style={{ top: place.top, left: place.left, width: place.width, padding: LIST_PADDING }}
          className="fixed z-[2147482000] rounded-2xl border-[0.5px] border-edge bg-menu shadow-(--shadow-popover)">
          {grid(3, place.gridHeight)}
        </div>,
        document.body,
      )}
    </>
  );
}
