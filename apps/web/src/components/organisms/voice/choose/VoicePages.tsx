import { useEffect, useState, type ReactNode } from "react";

import type { WirePreset } from "../../../../../../../packages/shared/voice-presets";
import type { VoiceServiceStatus } from "../../../../../../../packages/shared/voice-services";
import { ChevronRight } from "@/icons/index";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { consumeVoiceServiceTarget, useVoiceServiceTarget } from "@/lib/open-settings";
import { friendlyError } from "@/lib/plain-error";
import { useOwnVoicesInSettings } from "@/state/server-data/own-voices";
import { useStore } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import { TextField } from "@/components/atoms/TextField";
import { ItemRow, rowArrowCls, rowCls, RowText } from "@/components/molecules/Row";
import { useSubPage, type SubPage } from "@/components/molecules/sub-page";
import { Dropdown } from "@/components/molecules/Dropdown";
import { OwnVoicesInSettings } from "../own/OwnVoicesInSettings";
import { DictationHears } from "../presets/DictationHears";
import { KeepsRoomForWarnings } from "../presets/PartRow";
import { PresetList } from "../presets/PresetList";
import { PresetPage } from "../presets/PresetPage";
import { VOICE_FILES, VoiceFilesOnThisComputer, VoiceFilesPage } from "../presets/VoiceFiles";
import { serviceOf } from "../presets/presets";
import { ForEveryService } from "./EveryService";
import { Done, KeyGroup, PageHead, QUIET_NOTE, TAKO_AGENT_NAME, whyNot } from "./ServiceGroups";
import { ServiceTile } from "./ServiceLogo";
import {
  agentTakingCalls, saveOwnServer, serves, serviceName, useVoiceServices, useVoiceSettings,
  type KeyedServiceId, type ServiceId,
} from "./services";
import { phoneApp } from "@/lib/store-app";
import { useAgentInUse, useSavedPresets, useVoiceReadsThatFailed, useVoiceServiceList } from "@/state/server-data/voice";
import { Card } from "@/components/molecules/RowGroup";
import { VoiceNotRead } from "./VoiceNotRead";

const SERVICE_PAGE = "voice-service:";
const pageOf = (id: string) => `${SERVICE_PAGE}${id}`;
export const servicePage = (id: string): SubPage => ({ id: pageOf(id), title: t("settings.voice.title") });
const IDLE_MINUTES = [1, 2, 5, 10, 15, 30, 60] as const;

function ServiceRow({ id, hint, value, onOpen }: { id: ServiceId; hint: string; value?: ReactNode; onOpen: () => void }) {
  return (
    <Pressable look="row" data-voice-service={id} onClick={onOpen} className={cn(rowCls, "gap-x-3")}>
      <ServiceTile id={id} />
      <RowText title={serviceName(id)} hint={hint} />
      {value && <span className={cn("flex shrink-0 items-center gap-1.5", QUIET_NOTE)}>{value}</span>}
      <ChevronRight size={14} aria-hidden="true" className={cn(rowArrowCls, value && "-ms-1", "rtl:-scale-x-100")} />
    </Pressable>
  );
}

export function VoiceHome({ children }: { children: ReactNode }) {
  const { open } = useSubPage();
  const asked = useVoiceServiceTarget();
  useEffect(() => {
    if (!asked || phoneApp()) return;
    consumeVoiceServiceTarget();
    open(pageOf(asked), t("settings.voice.title"));
  }, [asked, open]);
  const { voice } = useVoiceSettings();
  const elevenLabsAgent = useAgentInUse(voice?.callService === "elevenlabs").value;
  const services = useVoiceServices() ?? [];
  const { value: presets } = useSavedPresets();
  const { isArriving: ownVoicesArrive } = useOwnVoicesInSettings();
  const notRead = useVoiceReadsThatFailed();
  const noPresetInUse = presets?.inUse === null || (voice?.callService === "elevenlabs" && elevenLabsAgent && !agentTakingCalls(elevenLabsAgent));
  const callsUse = noPresetInUse ? null : voice?.callService ?? null;
  const toService = (id: string) => open(`${SERVICE_PAGE}${id}`, t("settings.voice.title"));
  const troubleInUse = ({ needs }: WirePreset): string | null => {
    const agentCheck = elevenLabsAgent?.check;
    if (needs.some((need) => need.kind === "agent")) return agentCheck && !agentCheck.ok ? whyNot(agentCheck, elevenLabsAgent.agent?.name ?? TAKO_AGENT_NAME) : t("voice.use.none");
    if (needs.some((need) => need.kind === "key")) return t("voice.key.none");
    const thinking = needs.find((need) => need.kind === "engine");
    if (thinking) return t(thinking.why === "none-signed-in" ? "voice.parts.noAi" : "voice.parts.pickModel");
    return needs.some((need) => need.kind === "download") ? t("voice.local.notDownloaded") : null;
  };
  const inAPreset = new Set(presets?.builtIn.map(serviceOf));
  const hearOnly = services.filter((service) => service.configured && !inAPreset.has(service.id));
  if (notRead.nothingToShow) return <div className="min-h-[31rem]"><VoiceNotRead block="voice-unread" onTryAgain={notRead.askAgain} /></div>;
  if (!presets || ownVoicesArrive) return <div aria-busy="true" data-voice-lists-arriving="" className="min-h-[31rem]" />;
  return (
    <>
      <PresetList presets={presets} troubleInUse={troubleInUse} onOpen={toService} />
      <OwnVoicesInSettings />
      <Card label={t("voice.services.dictation")} data-settings-block="voice-dictation-use">
        <DictationHears presets={presets} besideALiveVoice={false} />
        {hearOnly.map((service) => (
          <ServiceRow key={service.id} id={service.id} hint={serves(service)} value={<Done>{t("voice.key.added")}</Done>} onOpen={() => toService(service.id)} />
        ))}
      </Card>
      {!phoneApp() && <VoiceFilesOnThisComputer />}
      <ForEveryService services={services} callsUse={callsUse} />
      {children}
    </>
  );
}

function OwnServerAddress() {
  const { state, dispatch } = useStore();
  const saved = { ownServerUrl: state.config?.voice?.ownServerUrl ?? "", ownServerModel: state.config?.voice?.ownServerModel ?? "" };
  const [draft, setDraft] = useState(saved);
  const [problem, setProblem] = useState<string | null>(null);
  const commit = async () => {
    if (draft.ownServerUrl === saved.ownServerUrl && draft.ownServerModel === saved.ownServerModel) return;
    setProblem(null);
    try { dispatch({ type: "configStatus", config: await saveOwnServer(draft) }); }
    catch (cause) { setProblem(friendlyError(cause)); }
  };
  const field = (name: keyof typeof draft, label: string, placeholder: string) => (
    <ItemRow title={label}>
      <TextField aria-label={label} dir="ltr" autoComplete="off" autoCapitalize="off" spellCheck={false} value={draft[name]} placeholder={placeholder}
        onValueChange={(typed) => setDraft({ ...draft, [name]: typed.trim() })} onBlur={() => void commit()} onEnter={() => void commit()} className="w-[280px] max-w-full" />
    </ItemRow>
  );
  return (
    <Card label={t("voice.settings.ownServer.title")} data-settings-block="voice-own-server" error={problem}>
      {field("ownServerUrl", t("voice.settings.ownServer.address"), "https://example.com/v1")}
      {field("ownServerModel", t("voice.settings.ownServer.model"), "whisper-1")}
    </Card>
  );
}

function HearingServicePage({ id }: { id: KeyedServiceId }) {
  const { value, failed, askAgain } = useVoiceServiceList();
  const service = value?.services.find((one) => one.id === id);
  if (!value && failed) return <VoiceNotRead block="voice-service-unread" onTryAgain={askAgain} />;
  if (!service) return null;
  return (
    <>
      <PageHead id={id} mark={<ServiceTile id={id} large />} title={serviceName(id)} line={serves(service)} />
      {id === "own-server" && <OwnServerAddress />}
      <KeyGroup service={service as VoiceServiceStatus & { id: KeyedServiceId }} agentStays={false} />
    </>
  );
}

const HEAR_ONLY: readonly ServiceId[] = ["groq", "assemblyai", "sarvam", "soniox", "own-server"];

export function voiceSubPage(at: string | undefined): ReactNode {
  if (at === VOICE_FILES) return <VoiceFilesPage />;
  if (!at?.startsWith(SERVICE_PAGE)) return null;
  const opened = at.slice(SERVICE_PAGE.length);
  const hearOnly = HEAR_ONLY.find((id) => id === opened);
  return hearOnly ? <HearingServicePage id={hearOnly as KeyedServiceId} /> : <KeepsRoomForWarnings key={opened}><PresetPage id={opened === "local" ? "computer" : opened} /></KeepsRoomForWarnings>;
}

export function IdleRow() {
  const { voice, save } = useVoiceSettings();
  if (!voice) return null;
  const minutes = IDLE_MINUTES.includes(voice.idleMinutes as (typeof IDLE_MINUTES)[number]) ? IDLE_MINUTES : [...IDLE_MINUTES, voice.idleMinutes].sort((one, two) => one - two);
  return (
    <ItemRow title={t("voice.settings.idle")}>
      <Dropdown data-settings-select="voice-idle" label={t("voice.settings.idle")} value={String(voice.idleMinutes)}
        options={minutes.map((count) => ({ value: String(count), label: t(count === 1 ? "voice.settings.idle.minute" : "voice.settings.idle.minutes", { count: String(count) }) }))}
        onValueChange={(minutes) => void save({ idleMinutes: Number(minutes) })} />
    </ItemRow>
  );
}
