import { useEffect, useId, useState, type ReactNode } from "react";

import type { WirePreset } from "../../../../../../../packages/shared/voice-presets";
import type { VoiceServiceStatus } from "../../../../../../../packages/shared/voice-services";
import { ChevronRight } from "@/icons";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { consumeVoiceServiceTarget, useVoiceServiceTarget } from "@/lib/open-settings";
import { friendlyError } from "@/lib/plain-error";
import { useStore } from "@/state/store";
import { rowCls, RowText, useSubPage, type SubPage } from "@/components/molecules/ListRows";
import { SettingRow, SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { SettingsSelect } from "@/components/atoms/SettingsSelect";
import { textFieldCls } from "@/components/molecules/GrokDialog";
import { DictationHears } from "@/components/organisms/voice/presets/DictationHears";
import { PresetList } from "@/components/organisms/voice/presets/PresetList";
import { PresetPage } from "@/components/organisms/voice/presets/PresetPage";
import { VOICE_FILES, VoiceFilesOnThisComputer, VoiceFilesPage } from "@/components/organisms/voice/presets/VoiceFiles";
import { serviceOf } from "@/components/organisms/voice/presets/presets";
import { ForEveryService } from "./EveryService";
import { Done, KeyGroup, PageHead, QUIET_NOTE, TAKO_AGENT_NAME, whyNot } from "./ServiceGroups";
import { ServiceTile } from "./ServiceLogo";
import {
  agentTakingCalls, saveOwnServer, serves, serviceName, useAgentForCalls, useVoiceServices, useVoiceSettings,
  type KeyedServiceId, type ServiceId,
} from "./services";
import { phoneApp } from "@/lib/store-app";
import { useSavedPresets, useVoiceReadsThatFailed } from "@/state/server-data/voice";
import { VoiceNotRead } from "./VoiceNotRead";

const SERVICE_PAGE = "voice-service:";
const pageOf = (id: string) => `${SERVICE_PAGE}${id}`;
export const servicePage = (id: string): SubPage => ({ id: pageOf(id), title: t("settings.voice.title") });
const IDLE_MINUTES = [1, 2, 5, 10, 15, 30, 60] as const;
const OPENS_PAGE = cn(rowCls, "w-full cursor-pointer gap-x-3 text-start outline-none hover:bg-ink/[0.035] active:bg-ink/[0.05] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus");

function ServiceRow({ id, hint, value, onOpen }: { id: ServiceId; hint: string; value?: ReactNode; onOpen: () => void }) {
  return (
    <button type="button" data-voice-service={id} onClick={onOpen}
      className={OPENS_PAGE}>
      <ServiceTile id={id} />
      <RowText title={serviceName(id)} hint={hint} />
      {value && <span className={cn("flex shrink-0 items-center gap-1.5", QUIET_NOTE)}>{value}</span>}
      <ChevronRight size={14} aria-hidden="true" className="-me-0.5 shrink-0 text-ink-tertiary rtl:-scale-x-100" />
    </button>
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
  const elevenLabsAgent = useAgentForCalls(voice?.callService === "elevenlabs");
  const services = useVoiceServices() ?? [];
  const { value: presets } = useSavedPresets();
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
  if (!presets) return <div aria-busy="true" data-voice-lists-arriving="" className="min-h-[31rem]" />;
  return (
    <>
      <PresetList presets={presets} troubleInUse={troubleInUse} onOpen={toService} />
      <SettingsGroup label={t("voice.services.dictation")} block="voice-dictation-use">
        <SettingsRows>
          <DictationHears presets={presets} besideALiveVoice={false} />
          {hearOnly.map((service) => (
            <ServiceRow key={service.id} id={service.id} hint={serves(service)} value={<Done>{t("voice.key.added")}</Done>} onOpen={() => toService(service.id)} />
          ))}
        </SettingsRows>
      </SettingsGroup>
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
  const id = useId();
  const commit = async () => {
    if (draft.ownServerUrl === saved.ownServerUrl && draft.ownServerModel === saved.ownServerModel) return;
    setProblem(null);
    try { dispatch({ type: "configStatus", config: await saveOwnServer(draft) }); }
    catch (cause) { setProblem(friendlyError(cause)); }
  };
  const field = (name: keyof typeof draft, label: string, placeholder: string) => (
    <SettingRow title={label}>
      <input id={`${id}-${name}`} aria-label={label} dir="ltr" autoComplete="off" autoCapitalize="off" spellCheck={false} value={draft[name]} placeholder={placeholder}
        onChange={(event) => setDraft({ ...draft, [name]: event.target.value.trim() })} onBlur={() => void commit()}
        onKeyDown={(event) => { if (event.key === "Enter") void commit(); }} className={cn(textFieldCls, "w-[280px] max-w-full font-mono text-[12px]")} />
    </SettingRow>
  );
  return (
    <SettingsGroup label={t("voice.settings.ownServer.title")} block="voice-own-server" footnote={problem && <span role="alert" className="text-danger">{problem}</span>}>
      <SettingsRows>
        {field("ownServerUrl", t("voice.settings.ownServer.address"), "https://example.com/v1")}
        {field("ownServerModel", t("voice.settings.ownServer.model"), "whisper-1")}
      </SettingsRows>
    </SettingsGroup>
  );
}

function HearingServicePage({ id }: { id: KeyedServiceId }) {
  const service = (useVoiceServices() ?? []).find((one) => one.id === id);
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
  return hearOnly ? <HearingServicePage id={hearOnly as KeyedServiceId} /> : <PresetPage key={opened} id={opened === "local" ? "computer" : opened} />;
}

export function IdleRow() {
  const { voice, save } = useVoiceSettings();
  if (!voice) return null;
  const minutes = IDLE_MINUTES.includes(voice.idleMinutes as (typeof IDLE_MINUTES)[number]) ? IDLE_MINUTES : [...IDLE_MINUTES, voice.idleMinutes].sort((one, two) => one - two);
  return (
    <SettingRow title={t("voice.settings.idle")}>
      <SettingsSelect data-settings-select="voice-idle" aria-label={t("voice.settings.idle")} value={String(voice.idleMinutes)}
        options={minutes.map((count) => ({ value: String(count), label: t(count === 1 ? "voice.settings.idle.minute" : "voice.settings.idle.minutes", { count: String(count) }) }))}
        onChange={(event) => void save({ idleMinutes: Number(event.target.value) })} />
    </SettingRow>
  );
}
