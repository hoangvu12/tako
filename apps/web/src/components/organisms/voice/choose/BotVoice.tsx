import { useRef, useState } from "react";

import { isACopyingModel, type OwnVoiceMissing } from "../../../../../../../packages/shared/own-voices";
import { VOICE_LANGUAGES } from "../../../../../../../packages/shared/voice-chat";
import type { SpeedChoice, Voice } from "../../../../../../../packages/shared/voice-services";
import type { VoiceListId, VoicesInUse } from "../../../../../../../packages/shared/wire";
import { PickerFrame, useOpensAsDrawer, usePicker } from "@/components/molecules/PickerFrame";
import { roomBelow } from "@/components/molecules/popup";
import { Button } from "@/components/atoms/Button";
import { PickerPill } from "@/components/atoms/PickerPill";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import { useCanSaySamples } from "@/state/server-data/call-voice";
import { useVoicesInUseOnTheBotsComputer } from "@/state/server-data/voice";
import { serviceName, speaks, useCallVoices, useLocalVoice, type CallChoice, type CallVoices } from "./services";
import { SpeedSlider } from "./SpeedSlider";
import { canBeHeard, type HeardVoice, SampleMark, useVoiceSample } from "./voice-sample";
import { gridHeight, inReadingOrder, isNamedByLanguage, VoiceGrid } from "./VoiceGrid";
import { OwnVoicesInTheGrid, ownVoicesHeight } from "../own/OwnVoicesInTheGrid";

export type VoicesOfThePerson = NonNullable<VoicesInUse["own"]>;

export interface BotVoices {
  offered: readonly HeardVoice[];
  mine?: VoicesOfThePerson & { saidInChat?: string; isInUse: boolean; cantUse?: string; missing?: OwnVoiceMissing };
  inUse?: HeardVoice;
  picked?: HeardVoice;
  pickIsGone: boolean;
  patchFor(voice: Pick<Voice, "id">): Required<Pick<Bot, "voices">>;
  picksWith(voice: Pick<Voice, "id">): Required<Pick<Bot, "voices">>;
}

export interface BotVoice {
  otherComputer?: string;
  service: CallChoice;
  list?: VoiceListId;
  speeds?: SpeedChoice;
  speed: number;
  language: string;
  own: BotVoices | "loading" | "failed" | "no-key" | null;
  readAgain?(): void;
}

const SWITCHES_TO_A_VOICE_OF_THE_LANGUAGE: VoiceListId = "deepgram";
const SPEEDS_DIFFER_BY_VOICE: VoiceListId = "deepgram";

function ownVoice(bot: Bot, { voices, list, usual, own: mine }: Pick<VoicesInUse, "list" | "usual" | "own"> & { voices: readonly HeardVoice[] }, saidInChat: string | undefined): BotVoices {
  const saved = bot.voices?.[list], speaksTheLanguage = (voice: Voice) => speaks(voice, bot.voiceLanguage ?? "auto");
  const mayBeInUse = list === SWITCHES_TO_A_VOICE_OF_THE_LANGUAGE ? voices.filter(speaksTheLanguage) : voices;
  const inUse = mayBeInUse.find(({ id }) => id === saved) ?? (usual === null ? undefined : mayBeInUse.find(({ id }) => id === usual) ?? mayBeInUse[0]);
  const offered = inReadingOrder(voices.filter((voice) => voice === inUse || speaksTheLanguage(voice)));
  const { own: ownPick, ...readyMade } = bot.voices ?? {}, elsewhere = mine?.fromElsewhere?.find(({ id }) => id === ownPick), missing = elsewhere && "missing" in elsewhere ? elsewhere.missing : undefined;
  const brought = elsewhere && "name" in elsewhere ? elsewhere : undefined, madeByThePerson = missing ? undefined : brought ?? mine?.voices.find(({ id }) => id === ownPick);
  const isInUse = madeByThePerson !== undefined && (brought ?? mine)!.canSpeak, speaksNow = isInUse ? { id: madeByThePerson.id, name: madeByThePerson.name, saidInChat } : inUse;
  const patchFor = ({ id }: Pick<Voice, "id">) => ({ voices: mine?.voices.some((one) => one.id === id) ? { own: id } : { [list]: id } });
  return {
    offered, inUse: speaksNow, picked: missing ? undefined : speaksNow,
    ...(mine ? { mine: { ...mine, saidInChat, isInUse, missing, ...(madeByThePerson && !isInUse ? { cantUse: madeByThePerson.name } : {}) } } : {}),
    pickIsGone: Boolean(saved) && !madeByThePerson && !voices.some(({ id }) => id === saved),
    patchFor, picksWith: (voice) => ({ voices: { ...(isACopyingModel(list) ? readyMade : bot.voices), ...patchFor(voice).voices } }),
  };
}

function withVoicesThere(read: CallVoices["read"] | null, bot: Bot, { value, failed }: ReturnType<typeof useVoicesInUseOnTheBotsComputer>): CallVoices["read"] | null {
  if (!bot.device || read === null || typeof read === "string" || !read.own) return read;
  const { own } = read, there = value?.inUse?.own;
  if (!there) return value || failed || !bot.voices?.own || own.voices.some(({ id }) => id === bot.voices?.own) ? read : "loading";
  return { ...read, own: { ...there, voices: [...there.voices, ...own.voices.filter(({ id }) => !there.voices.some((one) => one.id === id))] } };
}

export function useBotVoice(bot: Bot): BotVoice | null {
  const service = useStore().state.config?.voice?.callService ?? null;
  const found = useCallVoices();
  const local = useLocalVoice();
  const there = useVoicesInUseOnTheBotsComputer(bot.device !== undefined);
  const saysSamplesInItsChat = useCanSaySamples(service === "local" ? bot.threadId : null);
  if (!service) return null;
  const saidInChat = saysSamplesInItsChat ? bot.threadId : undefined, read = withVoicesThere(found?.read ?? null, bot, there), own = read === null || typeof read === "string" ? read : ownVoice(bot, saidInChat ? { ...read, voices: read.voices.map((voice) => ({ ...voice, saidInChat })) } : read, saidInChat);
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

export const anotherVoiceSpeaks = (own: BotVoices): boolean => own.pickIsGone || !own.inUse || own.mine?.missing !== undefined;

function whoSpeaksInstead(missing: OwnVoiceMissing, speaker: HeardVoice | undefined): string {
  const isAway = missing === "own-voice-away";
  if (!speaker) return t(isAway ? "voice.bot.ownIsAwayAgent" : "voice.bot.ownIsGoneAgent");
  return t(isAway ? "voice.bot.ownIsAway" : "voice.bot.ownIsGone", { voice: speaker.name });
}

export function voiceHint({ own, service, otherComputer }: BotVoice): string {
  if (own === null) return "";
  if (own === "loading") return t("voice.loading");
  if (own === "failed") return t("voice.listFailed");
  if (own === "no-key") return t("call.trouble.partKey", { service: serviceName(service) });
  if (own.mine?.cantUse !== undefined) return t("voice.own.cantSpeak", { model: own.mine.model, voices: t("voice.own.quoted", { voice: own.mine.cantUse }) });
  if (own.mine?.isInUse) return t("voice.own.oneOfYours");
  if (own.mine?.missing) return whoSpeaksInstead(own.mine.missing, own.inUse);
  if (!own.inUse) return t(own.pickIsGone ? "voice.bot.pickIsGoneAgent" : "voice.bot.agentsVoice");
  if (own.pickIsGone) return t("voice.bot.pickIsGone", { voice: own.inUse.name });
  if (service === "local" && otherComputer) return t(canBeHeard(own.inUse) ? "voice.bot.deviceVoiceHint" : "voice.bot.deviceVoice", { device: otherComputer });
  if (service === "local") return t("voice.bot.computerVoice");
  return t(canBeHeard(own.inUse) ? "voice.bot.voiceHint" : "voice.settings.bot.noSample", { service: serviceName(service) });
}

export function ReadVoicesAgain({ onPress }: { onPress?: () => void }) {
  return <Button size="row" data-voice-read-again="" onClick={onPress}>{t("common.tryAgain")}</Button>;
}

export const botColor = (bot: Pick<Bot, "color">): string => `var(--identity-${bot.color ?? "green"})`;

export const languageOptions = (): Array<{ value: string; label: string }> =>
  VOICE_LANGUAGES.map(([code, name]) => ({ value: code, label: code === "auto" ? t("voice.bot.autoDetect") : name }));

export function BotSpeed({ bot, voice, onChange, className }: { bot: Bot; voice: BotVoice; onChange: (speed: number) => void; className?: string }) {
  const { speeds } = voice, takesNoSpeed = speeds?.kind === "stops" && speeds.stops.length === 1;
  if (!speeds || takesNoSpeed) return <span data-speed-fixed="" className={cn("min-h-[18px] text-end text-[13px] leading-[18px] text-ink-secondary", className)}>{takesNoSpeed && t("voice.bot.normalSpeedOnly")}</span>;
  return <SpeedSlider choice={speeds} speed={voice.speed} color={botColor(bot)} label={t("voice.bot.speed")} onChange={onChange} className={className} />;
}

const LIST_PADDING = 12;
const MOST_ROWS = 10;
const FEWEST_ROWS_SHOWN = 3;
const NAMES_FIT_THREE_COLUMNS_FROM = 420;

export function BotVoicePicker({ own, onPick, onAdd }: { own: BotVoices; onPick: (voice: Pick<Voice, "id">) => unknown; onAdd(): void }) {
  const [card, setCard] = useState<{ columns: 2 | 3; height: number }>({ columns: 3, height: 0 });
  const row = useRef<HTMLElement>(null);
  const { phaseOf, press } = useVoiceSample();
  const { inUse, picked, offered, mine } = own;
  const phase = inUse && phaseOf(inUse);
  const isDrawer = useOpensAsDrawer();
  const { button, frame, close } = usePicker({
    onOpen: () => {
      row.current = button.ref.current!.closest<HTMLElement>("[data-panel-row]")!;
      const columns = row.current.offsetWidth < NAMES_FIT_THREE_COLUMNS_FROM || offered.some(isNamedByLanguage) ? 2 : 3;
      const heightOf = (rows: number) => gridHeight(offered.length, columns, rows);
      setCard({ columns, height: Math.min(heightOf(MOST_ROWS), Math.max(heightOf(FEWEST_ROWS_SHOWN), roomBelow(row.current) - 2 * LIST_PADDING - (mine ? ownVoicesHeight(mine) : 0))) });
    },
  });
  const pick = (voice: Pick<Voice, "id">) => {
    onPick(voice);
    close(true);
  };
  return (
    <>
      <span className="flex shrink-0 items-center gap-2">
        {inUse && canBeHeard(inUse) && (
          <Button size="row" icon={<SampleMark phase={phase} />} data-voice-hear="" aria-pressed={phase === "playing"} busy={phase === "waiting"} onClick={() => press(inUse)}>{t("voice.bot.hear")}</Button>
        )}
        <PickerPill {...button} value={picked?.name ?? t("voice.pick")} data-voice-open="" />
      </span>
      <PickerFrame {...frame} anchor={row} label={t("voice.bot.voice")} data-voice-panel="" initialFocus="[aria-checked=true]" className="w-(--anchor-width) p-3">
        {mine && <OwnVoicesInTheGrid mine={mine} model={mine.model} saidInChat={mine.saidInChat} value={picked?.id} isNarrow={isDrawer} onPick={(id) => pick({ id })} onAdd={() => { close(false); onAdd(); }} />}
        <VoiceGrid voices={offered} value={picked?.id} {...(isDrawer ? { columns: 1 } : card)} onPick={pick} />
      </PickerFrame>
    </>
  );
}
