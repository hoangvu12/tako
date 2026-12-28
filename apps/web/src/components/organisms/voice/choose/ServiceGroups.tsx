import { useRef, useState, type ReactNode } from "react";

import type { ElevenLabsAgentNeed, ElevenLabsAgentRefusal, ElevenLabsAgentState, VoiceServiceStatus } from "../../../../../../../packages/shared/voice-services";
import { CircleAlert, CircleCheck, ExternalLink } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { activeLocale, t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { friendlyError } from "@/lib/plain-error";
import { phoneApp } from "@/lib/store-app";
import { useStore } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import { askConfirm } from "@/components/molecules/ConfirmDialog";
import { rowCls, useSubPage } from "@/components/molecules/ListRows";
import { usePresetChanges } from "@/components/organisms/voice/presets/preset-calls";
import { SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { GetKeyLink, KeyForm, SavedKey, useKeyEntry } from "@/components/organisms/keys/KeyBox";
import { CutOnDesktop, Warning } from "./ModelRow";
import {
  choiceOf, removeServiceKey, removeTakoAgent, serviceName, stopTakingCalls,
  takeCallsWith, takeCallsWithChosenAgent, useVoiceSettings, type AgentChoice, type CallChoice, type KeyedServiceId, type OwnAgents,
} from "./services";
import { moveBetweenRadios } from "./radio-keys";

export const QUIET_NOTE = "text-[13px] leading-[18px] text-ink-secondary";
const ELEVENLABS_AGENTS = "https://elevenlabs.io/app/agents";

export const Done = ({ children }: { children: ReactNode }) => <><CircleCheck size={13} fill="currentColor" aria-hidden="true" className="text-success" />{children}</>;

export function PageHead({ id, mark, title, line }: { id: string; mark: ReactNode; title: string; line: string }) {
  return (
    <div data-voice-page={id} className="flex items-center gap-3.5 px-3">
      {mark}
      <div className="min-w-0">
        <h3 title={title} className="m-0 truncate text-[17px] font-medium leading-6 text-ink">{title}</h3>
        <p className={cn("m-0", QUIET_NOTE)}>{line}</p>
      </div>
    </div>
  );
}

export function KeyGroup({ service, agentStays, startsFocused = false }: { service: VoiceServiceStatus & { id: KeyedServiceId }; agentStays: boolean; startsFocused?: boolean }) {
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
            <KeyForm id={service.id} entry={entry} action={t("voice.key.save")} busyAction={t("voice.key.checking")} autoFocus={replacing || startsFocused}>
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

export function UseGroup({ inUse, worksNow = true, action, actions, busy, blocked, size, sizeWhenShown = size, onAct, onStop, rows = [], footnote }: {
  blocked?: boolean;
  size?: string | null;
  sizeWhenShown?: string | null;
  inUse: boolean;
  worksNow?: boolean;
  action: string;
  actions: readonly string[];
  busy?: boolean;
  onAct: () => void;
  onStop?: () => void;
  rows?: readonly ReactNode[];
  footnote?: ReactNode;
}) {
  const lastSize = useRef(sizeWhenShown);
  if (sizeWhenShown) lastSize.current = sizeWhenShown;
  const roomForSize = sizeWhenShown ?? lastSize.current;
  const shownInUse = inUse && worksNow;
  const LAYER = "col-start-1 row-start-1 flex min-h-8 min-w-0 flex-wrap items-center justify-end gap-2";
  const BUTTON = "ui-button ui-button-pill shrink-0";
  const SIZE = cn("tabular-nums", QUIET_NOTE), SAID = cn("flex items-center gap-1.5", QUIET_NOTE);
  const words = (label: ReactNode) => <SteadyLabel words={actions}>{label}</SteadyLabel>;
  const roomFor = (word: string) => <span data-word={word} className="before:content-[attr(data-word)]" />;
  const stops = t("voice.settings.stopUsing");
  const roomWhenInUse = (
    <span aria-hidden="true" className={cn(LAYER, "invisible")}>
      <span className={SAID}><Done>{roomFor(t("voice.use.title"))}</Done></span>
      {roomForSize && <span className={cn(SIZE, "max-sm:hidden")}>{roomFor(roomForSize)}</span>}
      <span className={BUTTON}>{words(roomFor(stops))}</span>
    </span>
  );
  const roomWhenNotInUse = (
    <span aria-hidden="true" className={cn(LAYER, "invisible")}>
      {roomForSize && <span className={SIZE}>{roomFor(roomForSize)}</span>}
      <span className={BUTTON}>{words(roomFor(action))}</span>
    </span>
  );
  return (
    <SettingsGroup label={t("voice.presets.theCall")} block="voice-use-calls" footnote={footnote}
      actions={(
        <span data-voice-use="calls" data-in-use={shownInUse ? "" : undefined} className="ms-auto grid min-h-8 min-w-0 justify-items-end">
          <span className={LAYER}>
            {shownInUse && <span className={SAID}><Done>{t("voice.use.title")}</Done></span>}
            {size && <span data-voice-download-size="" className={cn(SIZE, inUse && "max-sm:hidden")}>{size}</span>}
            {inUse
              ? onStop && <button type="button" className={BUTTON} disabled={busy} onClick={onStop}>{words(stops)}</button>
              : <button type="button" className={BUTTON} disabled={busy || blocked} aria-busy={busy || undefined} onClick={onAct}>{words(action)}</button>}
          </span>
          {inUse ? roomWhenNotInUse : roomWhenInUse}
        </span>
      )}>
      {rows.length > 0 && <SettingsRows>{rows}</SettingsRows>}
    </SettingsGroup>
  );
}

const TAKO: AgentChoice = { whose: "tako" };
export const TAKO_AGENT_NAME = "Tako";

const NEEDS = {
  private: "voice.settings.agent.need.private",
  voice: "voice.settings.agent.need.voice",
  instructions: "voice.settings.agent.need.instructions",
  "job-tool": "voice.settings.agent.need.jobTool",
  sound: "voice.settings.agent.need.sound",
} as const satisfies Record<ElevenLabsAgentNeed, string>;

const AGENT_TROUBLES = {
  key: "voice.key.refused",
  "no-access": "voice.settings.key.noAccess",
  allowance: "voice.settings.key.allowance",
  network: "voice.key.unreachable",
  service: "voice.settings.key.unexpected",
} as const satisfies Record<Exclude<ElevenLabsAgentRefusal["reason"], "not-ready" | "gone">, string>;

export function whyNot(refusal: ElevenLabsAgentRefusal, agent: string): string {
  if (refusal.reason === "not-ready") {
    const needs = new Intl.ListFormat(activeLocale(), { style: "long", type: "conjunction" }).format(refusal.needs.map((need) => t(NEEDS[need])));
    return t("voice.settings.agent.notReady", { agent, needs });
  }
  return refusal.reason === "gone" ? t("voice.settings.agent.goneNamed", { agent }) : t(AGENT_TROUBLES[refusal.reason], { service: serviceName("elevenlabs") });
}

const agentKey = (choice: AgentChoice): string => (choice.whose === "own" ? choice.id : "tako");

function useElevenLabsCalls(): (choice?: AgentChoice) => Promise<ElevenLabsAgentState> {
  const { use } = usePresetChanges();
  return async (choice) => {
    const state = await (choice ? takeCallsWith(choice) : takeCallsWithChosenAgent());
    if (!state.refused) await use("elevenlabs");
    return state;
  };
}

export function ElevenLabsCalls({ state, own, takesCalls, partRows, fallback }: {
  state: ElevenLabsAgentState;
  own: OwnAgents | null;
  takesCalls: boolean;
  partRows: readonly ReactNode[];
  fallback: CallChoice | null;
}) {
  const { save } = useVoiceSettings();
  const turnCallsOn = useElevenLabsCalls();
  const [chosen, setChosen] = useState<AgentChoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<{ agent: string; text: string } | null>(null);
  const inUse = state.agent ? choiceOf(state.agent) : null;
  const picked = chosen ?? inUse ?? TAKO;
  const listed = own && "agents" in own ? own.agents : [];
  const yours = state.agent?.whose === "own" && !listed.some(({ id }) => id === state.agent!.id) ? [state.agent, ...listed] : listed;
  const nameOf = (choice: AgentChoice) => (choice.whose === "tako" ? TAKO_AGENT_NAME : yours.find(({ id }) => id === choice.id)?.name ?? choice.id);
  const callsLeave = takesCalls && inUse !== null;
  const takoThere = state.takoAgent;

  const change = async (about: AgentChoice, ask: () => Promise<ElevenLabsAgentState>) => {
    setBusy(true);
    setTrouble(null);
    try {
      const answer = await ask();
      if (answer.refused) return setTrouble({ agent: agentKey(about), text: whyNot(answer.refused, nameOf(about)) });
      setChosen(null);
      if (!answer.agent && takesCalls && fallback) await save({ callService: fallback });
    } catch (error) {
      setTrouble({ agent: agentKey(about), text: friendlyError(error) });
    } finally {
      setBusy(false);
    }
  };
  const pick = (agent: AgentChoice) => {
    setChosen(agent);
    setTrouble(null);
    if (callsLeave && (agentKey(agent) !== agentKey(inUse) || (agent.whose === "tako" && !takoThere))) void change(agent, () => turnCallsOn(agent));
  };
  const removeTako = async () => {
    const leaves = callsLeave && inUse.whose === "tako";
    const after = !leaves ? "" : fallback ? ` ${t("voice.settings.agent.backTo", { service: serviceName(fallback) })}` : ` ${t("voice.settings.agent.callsStop")}`;
    const ok = await askConfirm({
      title: t("voice.settings.agent.removeTitle"),
      body: `${t("voice.settings.agent.removeBody")}${after} ${t("voice.settings.agent.restStays")}`,
      confirmLabel: t("voice.settings.agent.removeConfirm"),
      tone: "danger",
    });
    if (ok) await change(TAKO, removeTakoAgent);
  };

  const pickedInUse = inUse !== null && agentKey(inUse) === agentKey(picked);
  const check = pickedInUse && state.check && !state.check.ok ? state.check : null;
  const failing = trouble?.agent === agentKey(picked) ? trouble.text : check ? whyNot(check, state.agent!.name) : undefined;
  const action = failing ? (picked.whose === "tako" && !takoThere ? t("voice.settings.agent.setUpAgain") : t("common.checkAgain")) : t("voice.settings.useForCalls");
  const whereTheModelsAreSet = state.agent?.whose === "own"
    ? (
      <>
        {t("voice.models.ownAgent", { agent: state.agent.name })}
        <Pressable data-voice-open-elevenlabs="" onClick={() => void openExternalLink(ELEVENLABS_AGENTS)}
          className="ms-1.5 inline-flex cursor-pointer items-center gap-1 rounded text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus">
          {t("voice.models.openElevenLabs")}<ExternalLink size={11} aria-hidden="true" />
        </Pressable>
      </>
    )
    : t("voice.models.takoAgent");
  const radio = (agent: AgentChoice, title: string, sub?: string, end?: ReactNode) => {
    const on = agentKey(agent) === agentKey(picked);
    return (
      <div key={agentKey(agent)} data-voice-agent={agentKey(agent)} className={cn(rowCls, "relative min-h-[40px] gap-x-3 hover:bg-ink/[0.035] max-sm:flex-wrap")}>
        <span aria-hidden="true" className={cn("size-4 shrink-0 rounded-full", on ? "shadow-[inset_0_0_0_5px_var(--color-ink)]" : "shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--color-ink)_40%,transparent)]")} />
        <Pressable role="radio" aria-checked={on} disabled={busy} onClick={() => pick(agent)}
          className="min-w-0 flex-1 cursor-pointer text-start outline-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus">
          <span className="block text-[13px] leading-[18px] tracking-[0.015em] text-ink">{title}</span>
          {sub && <span className={cn("block", QUIET_NOTE)}>{sub}</span>}
        </Pressable>
        {end && <span className="relative shrink-0 max-sm:basis-full max-sm:ps-7">{end}</span>}
      </div>
    );
  };
  return (
    <>
      <UseGroup inUse={pickedInUse && takesCalls && !failing} action={action} busy={busy}
        actions={[t("voice.settings.useForCalls"), t("common.checkAgain"), t("voice.settings.agent.setUpAgain"), t("voice.settings.stopUsing")]}
        onAct={() => void change(picked, () => turnCallsOn(picked))} onStop={() => void change(picked, stopTakingCalls)}
        rows={partRows}
        footnote={<span className="block min-h-[2lh]">{failing ? <Warning>{phoneApp() ? failing : <CutOnDesktop text={failing} lines={2} />}</Warning> : whereTheModelsAreSet}</span>} />
      <SettingsGroup label={t("voice.settings.agent.title")} block="voice-agent" actions={<span className={QUIET_NOTE}>{t("voice.settings.agent.never")}</span>}
        footnote={own && ("trouble" in own
          ? <span role="alert">{whyNot({ ok: false, reason: own.trouble }, TAKO_AGENT_NAME)}</span>
          : yours.length === 0 && t("voice.settings.agent.noneOfYours"))}>
        <div role="radiogroup" aria-label={t("voice.settings.agent.title")} className="contents" onKeyDown={moveBetweenRadios}>
          <SettingsRows>
            {radio(TAKO, t("voice.settings.agent.tako"), t(takoThere ? "voice.settings.agent.takoAdded" : "voice.settings.agent.takoHint"),
              takoThere && <button type="button" data-voice-agent-remove="" className="ui-button ui-button-pill" disabled={busy} onClick={() => void removeTako()}>{t("voice.settings.agent.remove")}</button>)}
            {yours.map((agent) => radio({ whose: "own", id: agent.id }, agent.name))}
          </SettingsRows>
        </div>
      </SettingsGroup>
    </>
  );
}
