import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { VOICE_LANGUAGES } from "../../../../../../../packages/shared/voice-chat";
import type { SpeedChoice, Voice } from "../../../../../../../packages/shared/voice-services";
import type { VoiceListId, VoicesInUse } from "../../../../../../../packages/shared/wire";
import { ChevronDown } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { useStore, type Bot } from "@/state/store";
import { useCanSaySamples } from "@/state/server-data/call-voice";
import { serviceName, speaks, useCallVoices, useLocalVoice, type CallChoice } from "./services";
import { SpeedSlider } from "./SpeedSlider";
import { canBeHeard, type HeardVoice, SampleMark, useVoiceSample } from "./voice-sample";
import { gridHeight, VoiceGrid } from "./VoiceGrid";

export interface OwnVoice {
  offered: readonly HeardVoice[];
  /** Absent while the ElevenLabs agent's own voice speaks. */
  inUse?: HeardVoice;
  pickIsGone: boolean;
  patchFor(voice: Voice): Required<Pick<Bot, "voices">>;
}

export interface BotVoice {
  otherComputer?: string;
  service: CallChoice;
  list?: VoiceListId;
  speeds?: SpeedChoice;
  speed: number;
  language: string;
  own: OwnVoice | "loading" | "failed" | "no-key" | null;
  readAgain?(): void;
}

const SWITCHES_TO_A_VOICE_OF_THE_LANGUAGE: VoiceListId = "deepgram";
const SPEEDS_DIFFER_BY_VOICE: VoiceListId = "deepgram";

function ownVoice(bot: Bot, { voices, list, usual }: Pick<VoicesInUse, "list" | "usual"> & { voices: readonly HeardVoice[] }): OwnVoice {
  const saved = bot.voices?.[list], speaksTheLanguage = (voice: Voice) => speaks(voice, bot.voiceLanguage ?? "auto");
  const mayBeInUse = list === SWITCHES_TO_A_VOICE_OF_THE_LANGUAGE ? voices.filter(speaksTheLanguage) : voices;
  const inUse = mayBeInUse.find(({ id }) => id === saved) ?? (usual === null ? undefined : mayBeInUse.find(({ id }) => id === usual) ?? mayBeInUse[0]);
  const offered = voices.filter((voice) => voice === inUse || speaksTheLanguage(voice));
  return { offered, inUse, pickIsGone: Boolean(saved) && !voices.some(({ id }) => id === saved), patchFor: ({ id }) => ({ voices: { [list]: id } }) };
}

export function useBotVoice(bot: Bot): BotVoice | null {
  const service = useStore().state.config?.voice?.callService ?? null;
  const found = useCallVoices();
  const local = useLocalVoice();
  const saysSamplesInItsChat = useCanSaySamples(service === "local" ? bot.threadId : null);
  if (!service) return null;
  const read = found?.read ?? null, own = read === null || typeof read === "string" ? read : ownVoice(bot, saysSamplesInItsChat ? { ...read, voices: read.voices.map((voice) => ({ ...voice, saidInChat: bot.threadId })) } : read);
  const speedsAwaitTheVoice = own === "loading" && found?.list === SPEEDS_DIFFER_BY_VOICE && (bot.voices?.[found.list] !== undefined || (bot.voiceLanguage ?? "auto") !== "auto");
  return {
    otherComputer: bot.device?.name,
    service,
    list: found?.list,
    speeds: speedsAwaitTheVoice ? undefined : (own !== null && typeof own === "object" ? own.inUse?.speeds : undefined) ?? found?.speeds ?? (service === "local" ? local?.speeds : undefined),
    speed: Number(bot.voiceSpeed ?? 1),
    language: bot.voiceLanguage ?? "auto",
    own,
    readAgain: found?.readAgain,
  };
}

export const anotherVoiceSpeaks = (own: OwnVoice): boolean => own.pickIsGone || !own.inUse;

export function voiceHint({ own, service, otherComputer }: BotVoice): string {
  if (own === null) return "";
  if (own === "loading") return t("voice.loading");
  if (own === "failed") return t("voice.listFailed");
  if (own === "no-key") return t("call.trouble.partKey", { service: serviceName(service) });
  if (!own.inUse) return t(own.pickIsGone ? "voice.bot.pickIsGoneAgent" : "voice.bot.agentsVoice");
  if (own.pickIsGone) return t("voice.bot.pickIsGone", { voice: own.inUse.name });
  if (service === "local" && otherComputer) return t(canBeHeard(own.inUse) ? "voice.bot.deviceVoiceHint" : "voice.bot.deviceVoice", { device: otherComputer });
  if (service === "local") return t(canBeHeard(own.inUse) ? "voice.bot.computerVoiceHint" : "voice.bot.computerVoice");
  return t(canBeHeard(own.inUse) ? "voice.bot.voiceHint" : "voice.settings.bot.noSample", { service: serviceName(service) });
}

export function ReadVoicesAgain({ onPress }: { onPress?: () => void }) {
  return (
    <button type="button" data-voice-read-again="" onClick={onPress}
      className="inline-flex h-7 shrink-0 cursor-pointer items-center rounded-full bg-ink/8 px-3 text-[13px] leading-[18px] text-ink outline-none hover:bg-ink/12 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus">
      {t("common.tryAgain")}
    </button>
  );
}

export const botColor = (bot: Pick<Bot, "color">): string => `var(--identity-${bot.color ?? "green"})`;

export const languageOptions = (): Array<{ value: string; label: string }> =>
  VOICE_LANGUAGES.map(([code, name]) => ({ value: code, label: code === "auto" ? t("voice.bot.autoDetect") : name }));

export function BotSpeed({ bot, voice, onChange, className }: { bot: Bot; voice: BotVoice; onChange: (speed: number) => void; className?: string }) {
  const { speeds } = voice, takesNoSpeed = speeds?.kind === "stops" && speeds.stops.length === 1;
  if (!speeds || takesNoSpeed) return <span data-speed-fixed="" className={cn("min-h-[18px] text-end text-[13px] leading-[18px] text-ink-secondary", className)}>{takesNoSpeed && t("voice.bot.normalSpeedOnly")}</span>;
  return <SpeedSlider choice={speeds} speed={voice.speed} color={botColor(bot)} label={t("voice.bot.speed")} onChange={onChange} className={className} />;
}

const LIST_GAP = 4;
const LIST_PADDING = 12;
const WINDOW_EDGE = 8;
const FEWEST_ROWS_SHOWN = 3;

const ROWS_IN_ROW = 4;
const NEXT_ROW_PEEK = 28;

const NAMES_FIT_THREE_COLUMNS_FROM = 420;

interface ListPlace { top: number; left: number; width: number; columns: 2 | 3; gridHeight: number }

export function BotVoicePicker({ own, onPick }: { own: OwnVoice; onPick: (voice: Voice) => void }) {
  const [place, setPlace] = useState<ListPlace | "in-row" | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const { phaseOf, press } = useVoiceSample();
  const { inUse, offered } = own;
  const phase = inUse && phaseOf(inUse);
  const open = place !== null;
  const inRow = phoneApp();
  const grid = (columns: 2 | 3, height: number) => <VoiceGrid voices={offered} value={inUse?.id} columns={columns} height={height} onPick={(next) => { onPick(next); setPlace(null); opener.current!.focus({ preventScroll: true }); }} />;
  const layOverRowsBelow = () => {
    const card = opener.current!.closest("[data-panel-card-surface]")!.getBoundingClientRect();
    const top = opener.current!.closest("[data-panel-row]")!.getBoundingClientRect().bottom + LIST_GAP;
    const roomBelow = window.innerHeight - top - WINDOW_EDGE - 2 * LIST_PADDING;
    const columns = card.width < NAMES_FIT_THREE_COLUMNS_FROM ? 2 : 3;
    setPlace({ top, left: card.left, width: card.width, columns, gridHeight: Math.min(gridHeight(offered.length, columns, 10), Math.max(gridHeight(offered.length, columns, FEWEST_ROWS_SHOWN), roomBelow)) });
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
        {inUse && canBeHeard(inUse) && (
          <button type="button" data-voice-hear="" aria-pressed={phase === "playing"} aria-busy={phase === "waiting"} onClick={() => press(inUse)}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-ink/8 ps-2.5 pe-3 text-[13px] leading-[18px] text-ink outline-none hover:bg-ink/12 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus">
            <SampleMark phase={phase} />
            {t("voice.bot.hear")}
          </button>
        )}
        <button ref={opener} type="button" data-voice-open="" aria-expanded={open} onClick={() => (open ? setPlace(null) : inRow ? setPlace("in-row") : layOverRowsBelow())}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-ink/8 ps-3 pe-2.5 text-[13px] leading-[18px] text-ink outline-none hover:bg-ink/12 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus aria-expanded:bg-ink/16">
          {inUse?.name ?? t("voice.pick")}<ChevronDown size={12} aria-hidden="true" className={cn("text-ink-secondary", open && "rotate-180")} />
        </button>
      </span>
      {place === "in-row" && <div data-voice-panel="" className="basis-full pt-1.5">{grid(2, gridHeight(offered.length, 2, ROWS_IN_ROW) + (offered.length > 2 * ROWS_IN_ROW ? NEXT_ROW_PEEK : 0))}</div>}
      {place && place !== "in-row" && createPortal(
        <div ref={list} data-voice-panel="" style={{ top: place.top, left: place.left, width: place.width, padding: LIST_PADDING }}
          className="fixed z-[2147482000] rounded-2xl border-[0.5px] border-edge bg-menu shadow-(--shadow-popover)">
          {grid(place.columns, place.gridHeight)}
        </div>,
        document.body,
      )}
    </>
  );
}
