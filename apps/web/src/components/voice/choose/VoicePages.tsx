import { useEffect, useId, useState, type ReactNode } from "react";

import { VOICE_LANGUAGES } from "../../../../../../packages/shared/voice-chat";
import type { DictationServiceId, VoiceServiceStatus, VoiceSettings } from "../../../../../../packages/shared/voice-services";
import { ChevronRight, CircleAlert, CircleCheck, Mic, Plus, TriangleAlert } from "../../../icons";
import { activeLocale, t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { formatBytes } from "@/lib/format-bytes";
import { friendlyError } from "@/lib/plain-error";
import { useStore } from "@/state/store";
import { askConfirm } from "../../ConfirmDialog";
import { rowCls, RowText, useSubPage } from "../../ListRows";
import { SettingRow, SettingsGroup, SettingsRows } from "../../SettingsPrimitives";
import { SettingsSelect, type SettingsSelectOption } from "../../SettingsSelect";
import { textFieldCls } from "../../ui/GrokDialog";
import { SteadyLabel } from "../../ui/SteadyLabel";
import { GetKeyLink, KeyForm, SavedKey, useKeyEntry } from "./KeyBox";
import { ServiceLogo, ServiceTile } from "./ServiceLogo";
import {
  cancelLocalVoice, downloadLocalVoice, removeLocalVoice, pickCallAgent, removeServiceKey, removeTakoAgent, saveOwnServer, saveVoiceSettings, serves, serviceName, stopUsingAgent,
  useElevenLabsAgents, useLocalVoice, useVoiceServices, type AgentChoice, type AgentLack, type CallChoice, type ElevenLabsAgents, type KeyedServiceId, type LocalVoice,
  type ServiceId, type VoiceSettingsPatch,
} from "./services";

const ADD = "voice-add";
const MORE = "voice-more";
const SERVICE_PAGE = "voice-service:";
const pageOf = (id: ServiceId) => `${SERVICE_PAGE}${id}`;
const MORE_FOR_DICTATION: readonly ServiceId[] = ["sarvam", "soniox", "own-server"];
const MEGABYTE = 1024 * 1024;
const IDLE_MINUTES = [1, 2, 5, 10, 15, 30, 60] as const;
const QUIET_NOTE = "text-[13px] leading-[18px] text-ink-secondary";

const localSetUp = (local: LocalVoice | null): boolean => local?.model.phase === "ready";

function useVoiceSettings(): { voice: VoiceSettings | undefined; save(patch: VoiceSettingsPatch): Promise<void> } {
  const { state, dispatch } = useStore();
  const config = state.config;
  return {
    voice: config?.voice,
    save: async (patch) => {
      const voice = await saveVoiceSettings(patch);
      if (config) dispatch({ type: "configStatus", config: { ...config, voice } });
    },
  };
}

function ServiceRow({ id, hint, value, onOpen }: { id: ServiceId; hint: string; value?: ReactNode; onOpen: () => void }) {
  return (
    <button type="button" data-voice-service={id} onClick={onOpen}
      className={cn(rowCls, "w-full cursor-pointer gap-x-3 text-start outline-none hover:bg-ink/[0.035] active:bg-ink/[0.05] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus")}>
      <ServiceTile id={id} />
      <RowText title={serviceName(id)} hint={hint} />
      {value && <span className={cn("flex shrink-0 items-center gap-1.5", QUIET_NOTE)}>{value}</span>}
      <ChevronRight size={14} aria-hidden="true" className="-me-0.5 shrink-0 text-ink-tertiary rtl:-scale-x-100" />
    </button>
  );
}

const Done = ({ children }: { children: ReactNode }) => <><CircleCheck size={13} fill="currentColor" aria-hidden="true" className="text-success" />{children}</>;

function inUseOptions(ids: readonly CallChoice[] | readonly DictationServiceId[], current: string | null): SettingsSelectOption[] {
  const choices = ids.map((id) => ({ value: id as string, label: serviceName(id), preview: <ServiceLogo id={id} size={14} /> }));
  return current && choices.some((choice) => choice.value === current) ? choices : [{ value: current ?? "", label: current ? serviceName(current as ServiceId) : t("voice.use.none"), disabled: true }, ...choices];
}

export function VoiceHome({ children }: { children: ReactNode }) {
  const { open } = useSubPage();
  const { voice, save } = useVoiceSettings();
  const services = useVoiceServices() ?? [];
  const local = useLocalVoice();
  const keyed = services.filter((service) => service.id !== "local");
  const setUp = keyed.filter((service) => service.configured);
  const localReady = localSetUp(local);
  const forCalls: CallChoice[] = [...setUp.filter((service) => service.calls).map((service) => service.id as CallChoice), ...(localReady ? ["local" as const] : [])];
  const forDictation: DictationServiceId[] = [...setUp.filter((service) => service.dictation).map((service) => service.id as DictationServiceId), ...(localReady ? ["local" as const] : [])];
  const languages = [{ value: "auto", label: t("voice.use.automatic") }, ...VOICE_LANGUAGES.filter(([code]) => code !== "auto").map(([code, name]) => ({ value: code as string, label: name as string }))];
  return (
    <>
      <SettingsGroup label={t("voice.use.title")} block="voice">
        <SettingsRows>
          <SettingRow title={t("voice.services.calls")} subtitle={t("voice.settings.use.callsHint")}>
            <SettingsSelect data-settings-select="voice-calls" aria-label={t("voice.use.calls")} value={voice?.callService ?? ""}
              options={inUseOptions(forCalls, voice?.callService ?? null)} onChange={(event) => void save({ callService: event.target.value as CallChoice })} />
          </SettingRow>
          <SettingRow title={t("voice.services.dictation")} subtitle={t("voice.settings.use.dictationHint")}>
            <SettingsSelect data-settings-select="voice-dictation" aria-label={t("voice.use.dictation")} value={voice?.dictationService ?? ""}
              options={inUseOptions(forDictation, voice?.dictationService ?? null)} onChange={(event) => void save({ dictationService: event.target.value as DictationServiceId })} />
          </SettingRow>
          <SettingRow title={t("settings.voice.language")} subtitle={t("settings.voice.languageHint")}>
            <SettingsSelect data-settings-select="voice-language" aria-label={t("settings.voice.language")} value={voice?.language ?? "auto"}
              options={languages} onChange={(event) => void save({ language: event.target.value })} />
          </SettingRow>
        </SettingsRows>
      </SettingsGroup>
      <SettingsGroup label={t("voice.settings.services")} block="voice-services" actions={<span className={QUIET_NOTE}>{t("voice.services.lead")}</span>}>
        <SettingsRows>
          {setUp.map((service) => (
            <ServiceRow key={service.id} id={service.id} hint={serves(service)} value={<Done>{t("voice.key.added")}</Done>} onOpen={() => open(pageOf(service.id), t("settings.voice.title"))} />
          ))}
          {localReady && <ServiceRow id="local" hint={t("voice.settings.serves.both")} value={<Done>{t("voice.local.downloaded")}</Done>} onOpen={() => open(pageOf("local"), t("settings.voice.title"))} />}
          <button type="button" data-voice-add="" onClick={() => open(ADD, t("voice.settings.add"))}
            className={cn(rowCls, "w-full cursor-pointer gap-x-3 text-start outline-none hover:bg-ink/[0.035] active:bg-ink/[0.05] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus")}>
            <span className="flex size-[30px] shrink-0 items-center justify-center rounded-full border border-dashed border-ink/30 text-ink-secondary"><Plus size={14} aria-hidden="true" /></span>
            <RowText title={t("voice.settings.add")} hint={t("voice.settings.addHint")} />
            <ChevronRight size={14} aria-hidden="true" className="-me-0.5 shrink-0 text-ink-tertiary rtl:-scale-x-100" />
          </button>
        </SettingsRows>
      </SettingsGroup>
      {children}
    </>
  );
}

function AddPage({ more }: { more: boolean }) {
  const { open } = useSubPage();
  const services = (useVoiceServices() ?? []).filter((service) => service.id !== "local" && !service.configured);
  const local = useLocalVoice();
  const tucked = services.filter((service) => MORE_FOR_DICTATION.includes(service.id));
  const listed = more ? tucked : services.filter((service) => !tucked.includes(service));
  const toService = (id: ServiceId) => open(pageOf(id), t("voice.settings.add"));
  return (
    <>
      {listed.length > 0 && (
        <SettingsGroup label={t("voice.settings.ownKey")} block="voice-add" actions={<span className={QUIET_NOTE}>{t("voice.services.lead")}</span>}>
          <SettingsRows>
            {listed.map((service) => <ServiceRow key={service.id} id={service.id} hint={serves(service)} onOpen={() => toService(service.id)} />)}
          </SettingsRows>
        </SettingsGroup>
      )}
      {!more && local?.available && !localSetUp(local) && (
        <SettingsGroup label={t("voice.settings.noKey")} block="voice-add-local">
          <SettingsRows>
            <ServiceRow id="local" hint={t("voice.settings.localHint", { size: formatBytes(local.size) })} onOpen={() => toService("local")} />
          </SettingsRows>
        </SettingsGroup>
      )}
      {!more && tucked.length > 0 && (
        <SettingsGroup block="voice-add-more">
          <SettingsRows>
            <button type="button" data-voice-more="" onClick={() => open(MORE, t("voice.settings.add"))}
              className={cn(rowCls, "w-full cursor-pointer gap-x-3 text-start outline-none hover:bg-ink/[0.035] active:bg-ink/[0.05] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus")}>
              <span className="flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-ink/[0.06] text-ink-secondary"><Mic size={16} aria-hidden="true" /></span>
              <RowText title={t("voice.settings.more")} hint={t("voice.settings.moreHint")} />
              <ChevronRight size={14} aria-hidden="true" className="-me-0.5 shrink-0 text-ink-tertiary rtl:-scale-x-100" />
            </button>
          </SettingsRows>
        </SettingsGroup>
      )}
    </>
  );
}

function PageHead({ id, line }: { id: ServiceId; line: string }) {
  return (
    <div data-voice-page={id} className="flex items-center gap-3.5 px-3">
      <ServiceTile id={id} large />
      <div className="min-w-0">
        <h3 className="m-0 truncate text-[17px] font-medium leading-6 text-ink">{serviceName(id)}</h3>
        <p className={cn("m-0", QUIET_NOTE)}>{line}</p>
      </div>
    </div>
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

function KeyGroup({ service, agentStays }: { service: VoiceServiceStatus & { id: KeyedServiceId }; agentStays: boolean }) {
  const { dispatch } = useStore();
  const { open, at } = useSubPage();
  const [replacing, setReplacing] = useState(false);
  const entry = useKeyEntry(service.id, () => {
    setReplacing(false);
    if (at) open(at, t("settings.voice.title"));
  });
  const name = serviceName(service.id);
  const remove = async () => {
    const body = agentStays ? `${t("keys.row.removeBody")} ${t("voice.settings.agent.staysBehind")}` : t("keys.row.removeBody");
    if (!(await askConfirm({ title: t("keys.row.removeTitle", { label: t("voice.providerKey", { provider: name }) }), body, confirmLabel: t("keys.row.remove"), tone: "danger" }))) return;
    dispatch({ type: "configStatus", config: await removeServiceKey(service.id) });
  };
  const editing = !service.configured || replacing;
  return (
    <SettingsGroup label={t("voice.settings.key")} block="voice-key" actions={!service.configured && <span className={QUIET_NOTE}>{t("voice.services.lead")}</span>}
      footnote={editing && (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-[18px]">
          {entry.problem && <span role="alert" className="flex items-center gap-1.5 text-danger"><CircleAlert size={13} fill="currentColor" aria-hidden="true" />{entry.problem}</span>}
          <GetKeyLink id={service.id} />
        </span>
      )}>
      <SettingsRows>
        <div className={cn(rowCls, "min-h-[52px]")}>
          {editing ? (
            <KeyForm id={service.id} entry={entry} action={t("voice.key.save")} busyAction={t("voice.key.checking")} buttonClassName="px-4" autoFocus={replacing}>
              {replacing && <button type="button" className="ui-button ui-button-pill h-9 shrink-0 px-4" onClick={() => setReplacing(false)}>{t("voice.key.cancel")}</button>}
            </KeyForm>
          ) : (
            <>
              <SavedKey last4={service.last4} className="flex-1 ps-0.5" />
              <button type="button" data-voice-key-replace="" className="ui-button ui-button-pill shrink-0" onClick={() => setReplacing(true)}>{t("settings.voice.keyReplace")}</button>
              <button type="button" data-voice-key-remove="" className="ui-button ui-button-pill shrink-0" onClick={() => void remove()}>{t("settings.voice.keyRemove")}</button>
            </>
          )}
        </div>
      </SettingsRows>
    </SettingsGroup>
  );
}

function UseRow({ title, hint, warn, inUse, action, busyActions, busy, onAct, onStop, kind }: {
  title: string;
  hint?: string;
  warn?: string;
  inUse: boolean;
  action: string;
  busyActions: readonly string[];
  busy?: boolean;
  onAct: () => void;
  onStop?: () => void;
  kind: "calls" | "dictation";
}) {
  return (
    <div role="group" aria-label={title} data-voice-use={kind} data-in-use={inUse ? "" : undefined} className={cn(rowCls, "min-h-[52px]")}>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] leading-[18px] tracking-[0.015em] text-ink">{title}</div>
        {warn
          ? <div role="alert" className="flex items-start gap-1.5 text-[13px] leading-[18px] text-ink"><TriangleAlert size={13} fill="currentColor" aria-hidden="true" className="mt-0.5 shrink-0 text-warning" />{warn}</div>
          : hint && <div className={QUIET_NOTE}>{hint}</div>}
      </div>
      {inUse && <span className={cn("flex shrink-0 items-center gap-1.5", QUIET_NOTE)}><Done>{t("voice.use.title")}</Done></span>}
      {inUse
        ? onStop && <button type="button" className="ui-button ui-button-pill shrink-0" disabled={busy} onClick={onStop}>{t("voice.settings.stopUsing")}</button>
        : <button type="button" className="ui-button ui-button-pill shrink-0" disabled={busy} aria-busy={busy || undefined} onClick={onAct}><SteadyLabel words={busyActions}>{action}</SteadyLabel></button>}
    </div>
  );
}

const LACKS = {
  public: "voice.settings.agent.lack.public",
  "per-call-settings": "voice.settings.agent.lack.perCall",
  "job-tool": "voice.settings.agent.lack.jobTool",
} as const satisfies Record<AgentLack, string>;

const sameAgent = (one: AgentChoice | null, other: AgentChoice | null): boolean =>
  one?.kind === other?.kind && (one?.kind !== "own" || other?.kind !== "own" || one.id === other.id);

function agentNamed(agents: ElevenLabsAgents, choice: AgentChoice): string {
  return choice.kind === "tako" ? "Tako" : agents.agents.find((agent) => agent.id === choice.id)?.name ?? choice.id;
}

function ElevenLabsCalls({ agents, dictationRow, fallback }: { agents: ElevenLabsAgents; dictationRow: ReactNode; fallback: string | null }) {
  const [chosen, setChosen] = useState<AgentChoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<{ agent: AgentChoice; text: string } | null>(null);
  const picked = chosen ?? agents.inUse ?? { kind: "tako" };
  const deleted = agents.tako === "deleted" && picked.kind === "tako";

  const take = async (agent: AgentChoice | null) => {
    setBusy(true);
    setTrouble(null);
    const answer = await (agent ? pickCallAgent(agent) : stopUsingAgent());
    setBusy(false);
    if (answer.ok) return setChosen(null);
    if (!agent) return;
    const name = agentNamed(agents, agent);
    setTrouble({
      agent,
      text: "lacks" in answer
        ? t("voice.settings.agent.cannot", { agent: name, reasons: new Intl.ListFormat(activeLocale(), { style: "long", type: "conjunction" }).format(answer.lacks.map((lack) => t(LACKS[lack]))) })
        : answer.error,
    });
  };
  const pick = (agent: AgentChoice) => {
    setChosen(agent);
    setTrouble(null);
    if (agents.inUse && !sameAgent(agent, agents.inUse)) void take(agent);
  };
  const removeTako = async () => {
    const ok = await askConfirm({
      title: t("voice.settings.agent.removeTitle"),
      body: `${t("voice.settings.agent.removeBody")} ${fallback ? t("voice.settings.agent.backTo", { service: fallback }) : t("voice.settings.agent.callsStop")} ${t("voice.settings.agent.restStays")}`,
      confirmLabel: t("voice.settings.agent.removeConfirm"),
      tone: "danger",
    });
    if (ok) await removeTakoAgent();
  };

  const failing = trouble && sameAgent(trouble.agent, picked) ? trouble.text : deleted ? t("voice.settings.agent.gone") : undefined;
  const using = agents.inUse !== null && sameAgent(agents.inUse, picked) && !failing;
  const action = failing ? (deleted ? t("voice.settings.agent.setUpAgain") : t("common.checkAgain")) : t("voice.settings.useForCalls");
  const hint = agents.inUse
    ? agents.inUse.kind === "tako" ? t("voice.settings.agent.usesTako") : t("voice.settings.agent.usesOwn", { agent: agentNamed(agents, agents.inUse) })
    : t("voice.settings.agent.callsHint");
  const radio = (agent: AgentChoice, title: string, sub?: string, end?: ReactNode) => {
    const on = sameAgent(agent, picked);
    return (
      <div key={agent.kind === "own" ? agent.id : "tako"} data-voice-agent={agent.kind === "own" ? agent.id : "tako"} className={cn(rowCls, "relative min-h-[40px] gap-x-3 hover:bg-ink/[0.035]")}>
        <span aria-hidden="true" className={cn("size-4 shrink-0 rounded-full", on ? "shadow-[inset_0_0_0_5px_var(--color-ink)]" : "shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--color-ink)_40%,transparent)]")} />
        <button type="button" role="radio" aria-checked={on} disabled={busy} onClick={() => pick(agent)}
          className="min-w-0 flex-1 cursor-pointer text-start outline-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus">
          <span className="block text-[13px] leading-[18px] tracking-[0.015em] text-ink">{title}</span>
          {sub && <span className={cn("block", QUIET_NOTE)}>{sub}</span>}
        </button>
        {end && <span className="relative shrink-0">{end}</span>}
      </div>
    );
  };
  return (
    <>
      <SettingsGroup label={t("voice.settings.useItFor")} block="voice-use">
        <SettingsRows>
          <UseRow kind="calls" title={t("voice.services.calls")} hint={hint} warn={failing} inUse={using} action={action} busy={busy}
            busyActions={[t("voice.settings.useForCalls"), t("common.checkAgain"), t("voice.settings.agent.setUpAgain")]}
            onAct={() => void take(picked)} onStop={() => void take(null)} />
          {dictationRow}
        </SettingsRows>
      </SettingsGroup>
      <SettingsGroup label={t("voice.settings.agent.title")} block="voice-agent" actions={<span className={QUIET_NOTE}>{t("voice.settings.agent.never")}</span>}
        footnote={agents.agents.length === 0 && t("voice.settings.agent.noneOfYours")}>
        <div role="radiogroup" aria-label={t("voice.settings.agent.title")} className="contents">
          <SettingsRows>
            {radio({ kind: "tako" }, t("voice.settings.agent.tako"), t(agents.tako === "added" ? "voice.settings.agent.takoAdded" : "voice.settings.agent.takoHint"),
              agents.tako === "added" && <button type="button" data-voice-agent-remove="" className="ui-button ui-button-pill" onClick={() => void removeTako()}>{t("voice.settings.agent.remove")}</button>)}
            {agents.agents.map((agent) => radio({ kind: "own", id: agent.id }, agent.name))}
          </SettingsRows>
        </div>
      </SettingsGroup>
    </>
  );
}

function ServicePage({ id }: { id: KeyedServiceId }) {
  const services = useVoiceServices() ?? [];
  const local = useLocalVoice();
  const { voice, save } = useVoiceSettings();
  const elevenLabs = id === "elevenlabs";
  const agents = useElevenLabsAgentsWhen(elevenLabs && services.some((one) => one.id === id && one.configured));
  const service = services.find((one) => one.id === id);
  if (!service) return null;
  const keyed = service as VoiceServiceStatus & { id: KeyedServiceId };
  const other = services.find((one) => one.id !== id && one.id !== "local" && one.calls && one.configured);
  const fallback = other ? serviceName(other.id) : localSetUp(local) ? serviceName("local") : null;
  const dictationRow = service.dictation && (
    <UseRow kind="dictation" title={t("voice.services.dictation")} inUse={voice?.dictationService === id} action={t("voice.settings.useForDictation")}
      busyActions={[t("voice.settings.useForDictation")]} onAct={() => void save({ dictationService: id as DictationServiceId })} />
  );
  return (
    <>
      <PageHead id={id} line={serves(service)} />
      {id === "own-server" && <OwnServerAddress />}
      <KeyGroup service={keyed} agentStays={elevenLabs && agents?.tako === "added"} />
      {service.configured && (elevenLabs
        ? agents && <ElevenLabsCalls agents={agents} dictationRow={dictationRow} fallback={fallback} />
        : (
          <SettingsGroup label={t("voice.settings.useItFor")} block="voice-use">
            <SettingsRows>
              {service.calls && (
                <UseRow kind="calls" title={t("voice.services.calls")} inUse={voice?.callService === id} action={t("voice.settings.useForCalls")}
                  busyActions={[t("voice.settings.useForCalls")]} onAct={() => void save({ callService: id as CallChoice })} />
              )}
              {dictationRow}
            </SettingsRows>
          </SettingsGroup>
        ))}
    </>
  );
}

function useElevenLabsAgentsWhen(wanted: boolean): ElevenLabsAgents | null {
  const found = useElevenLabsAgents();
  return wanted ? found : null;
}

function LocalPage() {
  const local = useLocalVoice();
  const { voice, save } = useVoiceSettings();
  const { open, at, stack } = useSubPage();
  const [failed, setFailed] = useState(false);
  const setUp = localSetUp(local);
  const underVoice = stack?.at(-1)?.title === t("settings.voice.title");
  useEffect(() => { if (setUp && at && !underVoice) open(at, t("settings.voice.title")); }, [setUp, at, underVoice, open]);
  if (!local) return null;
  const act = (run: () => Promise<void>) => () => { setFailed(false); void run().catch(() => setFailed(true)); };
  const { model } = local;
  const size = formatBytes(local.size);
  const cutShort = model.phase === "unfinished" || model.phase === "failed";
  const stopped = failed || cutShort;
  const soFar = (received: number) => t("voice.local.progress", { done: String(Math.round(received / MEGABYTE)), size });
  const row = model.phase === "downloading"
    ? { title: t("voice.settings.local.downloading"), hint: soFar(model.received), button: t("voice.key.cancel"), run: act(cancelLocalVoice) }
    : model.phase === "ready"
      ? { title: t("voice.local.downloaded"), hint: t("voice.local.space", { size }), button: t("voice.local.remove"), run: act(removeLocalVoice) }
      : stopped
        ? { title: t("voice.settings.local.failed"), hint: cutShort ? soFar(model.received) : t("voice.settings.local.size", { size }), button: cutShort ? t("voice.local.download") : t("common.tryAgain"), run: act(downloadLocalVoice) }
        : { title: t("voice.local.notDownloaded"), hint: t("voice.settings.local.size", { size }), button: t("voice.local.download"), run: act(downloadLocalVoice) };
  return (
    <>
      <PageHead id="local" line={t("voice.settings.local.line")} />
      <SettingsGroup label={t("voice.settings.local.files")} block="voice-local"
        footnote={model.phase === "downloading" ? `${t("voice.local.limits")} ${t("voice.local.goesOn")}` : t("voice.local.limits")}>
        <SettingsRows>
          <div data-voice-local={model.phase} className={cn(rowCls, "min-h-[52px]")}>
            <RowText title={row.title} hint={row.hint} tone={model.phase === "failed" || (failed && model.phase === "missing") ? "danger" : undefined} />
            {"received" in model && (
              <div role="progressbar" aria-label={row.title} aria-valuemin={0} aria-valuemax={model.total} aria-valuenow={model.received} className="h-1.5 w-[180px] shrink overflow-hidden rounded-full bg-ink/10">
                <span className="block h-full rounded-full bg-ink" style={{ width: `${model.total ? (model.received / model.total) * 100 : 0}%` }} />
              </div>
            )}
            {cutShort && <button type="button" data-voice-local-clear="" className="ui-button ui-button-pill shrink-0" onClick={act(cancelLocalVoice)}>{t("voice.local.remove")}</button>}
            <button type="button" data-voice-local-act="" className="ui-button ui-button-pill shrink-0" onClick={row.run}>{row.button}</button>
          </div>
        </SettingsRows>
      </SettingsGroup>
      {model.phase === "ready" && (
        <SettingsGroup label={t("voice.settings.useItFor")} block="voice-use">
          <SettingsRows>
            <UseRow kind="calls" title={t("voice.services.calls")} inUse={voice?.callService === "local"} action={t("voice.settings.useForCalls")}
              busyActions={[t("voice.settings.useForCalls")]} onAct={() => void save({ callService: "local" })} />
            <UseRow kind="dictation" title={t("voice.services.dictation")} inUse={voice?.dictationService === "local"} action={t("voice.settings.useForDictation")}
              busyActions={[t("voice.settings.useForDictation")]} onAct={() => void save({ dictationService: "local" })} />
          </SettingsRows>
        </SettingsGroup>
      )}
    </>
  );
}

export function voiceSubPage(at: string | undefined): ReactNode {
  if (at === ADD) return <AddPage more={false} />;
  if (at === MORE) return <AddPage more />;
  if (!at?.startsWith(SERVICE_PAGE)) return null;
  const service = at.slice(SERVICE_PAGE.length) as ServiceId;
  return service === "local" ? <LocalPage /> : <ServicePage id={service} />;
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
