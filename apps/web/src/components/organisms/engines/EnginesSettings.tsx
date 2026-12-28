import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import { Check, KeyRound, Loader2, RefreshCw } from "@/icons";

import { useStore, type InstanceInfo } from "@/state/store";
import { EngineCard, engineReady } from "./EngineLibrary";
import { disconnectedAi, useConnectedBefore } from "@/lib/ai-connected-before";
import { cn } from "@/lib/cn";
import { inAiOrder, useAiOrder } from "@/lib/ai-order";
import { activeLocale, t } from "@/lib/i18n";
import { ApiKeyEngineManage, EngineSetup, EngineUpdateNotice, EngineWarningNotice } from "./EngineSetup";
import { isApiKeyEngine } from "@/lib/engine-needs";
import { AppCopyNotice } from "./EngineAppCopy";
import { forgetAppCopySwitches } from "@/state/engine-install";
import { AccountsCard, AddAccount, accountGroupOf, type AccountGroup } from "./EngineAccounts";
import { DEVICE_SIGN_IN_COPY, deviceSignInProvider } from "./DeviceSignIn";
import { AntigravityFreeSpace } from "./AntigravityFreeSpace";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { Dropdown } from "@/components/molecules/Dropdown";
import { Card, FormDialog, FormField, ItemRow, LabelAction, NavRow, NoteRow, useSubPage } from "@/components/molecules/ListRows";
import { textFieldCls } from "@/components/molecules/GrokDialog";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { useSteadyRows } from "@/lib/use-steady-rows";
import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { friendlyError } from "@/lib/plain-error";
import { LoadFailedRow } from "@/components/molecules/LoadFailedRow";
import { useOtherDevice } from "@/lib/other-device";
import { useAiAppActions, useHiddenAiRemovals, useHiddenAis, useProgramsFound, type HiddenAi, type ProgramTest } from "@/state/server-data/ai-apps";
import { AiCards, aiCardTiles } from "@/components/organisms/onboarding/AiCards";
import { connectedCards, readConnectedCache } from "@/components/organisms/onboarding/ai-connected-cache";
import type { AiTileId } from "@/components/organisms/onboarding/funnel";

function CustomPicker({ instance, cliDefault, onClose, onSaved }: {
  instance: InstanceInfo;
  cliDefault?: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { setProgram, testProgram } = useAiAppActions();
  const found = useProgramsFound(cliDefault ?? "");
  const candidates = found.value ?? instance.cliCandidates ?? null;
  const [picked, setPicked] = useState(instance.cli ?? "");
  const selected = candidates?.includes(picked) ? picked : "";
  const [manual, setManual] = useState<string>(
    instance.cli && !(instance.cliCandidates ?? []).includes(instance.cli) ? instance.cli : "",
  );
  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<ProgramTest | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const value = manual.trim() || selected;
  const dirty = value !== (instance.cli ?? "");
  const busy = probing || saving;

  useEffect(() => {
    setProbe(null);
  }, [value]);

  const persist = () => {
    if (busy || !value || !dirty) return;
    setSaving(true);
    setError(null);
    setProgram(instance.instanceId, value)
      .then(onSaved)
      .then(onClose)
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setSaving(false));
  };

  const save = () => {
    if (busy || !value || !dirty) return;
    setProbing(true);
    setError(null);
    testProgram(value, instance.driverKind)
      .then((result) => {
        setProbe(result);
        if (result.ok) persist();
      })
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setProbing(false));
  };

  const failed = probe !== null && !probe.ok;
  return (
    <FormDialog
      data-panel-modal="engine-cli"
      title={t("engines.setCli")}
      description={t("settings.s2.engine.setCliNote")}
      width={460}
      saveLabel={failed ? t("engines.saveAnyway") : t("common.save")}
      canSave={Boolean(value) && dirty}
      busy={busy}
      error={error ?? (failed && probe?.message ? t("engines.testFailed", { message: probe.message }) : undefined)}
      onSave={failed ? persist : save}
      onClose={onClose}
    >
      <FormField label={t("settings.s2.engine.detected")}>
        <Dropdown
          look="field"
          className="font-mono"
          listClassName="font-mono max-w-[min(460px,calc(100vw-16px))]"
          value={manual.trim() ? "" : selected}
          options={[{ value: "", label: t("engines.selectBinary") }, ...(candidates ?? []).map((path) => ({ value: path, label: path, title: path }))]}
          onValueChange={(path) => {
            setPicked(path);
            setManual("");
          }}
          label={t("engines.detectedAria", { name: instance.displayName })}
          disabled={busy || !candidates?.length}
        />
      </FormField>
      <FormField label={t("settings.s2.engine.binaryPath")}>
        <input
          type="text"
          value={manual}
          onChange={(e) => setManual(e.target.value)}
          placeholder={candidates?.length ? t("engines.manualPath") : "/absolute/path/to/cli"}
          aria-label={t("engines.customAria", { name: instance.displayName })}
          spellCheck={false}
          disabled={busy}
          className={cn(textFieldCls, "font-mono text-[12px] placeholder:font-sans")}
        />
      </FormField>
      {probe?.ok && probe.version && <p role="status" className="m-0 text-[12px] leading-4 text-success">{t("engines.testPassed", { version: probe.version })}</p>}
    </FormDialog>
  );
}

function EngineAdvanced({ instance }: { instance: InstanceInfo }) {
  const { setProgram, updateClaude: update } = useAiAppActions();
  const { refreshInstances } = useStore();
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [updatedVersion, setUpdatedVersion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wasOpenFor = useRef<string | null>(null);

  useEffect(() => {
    if (wasOpenFor.current !== null && wasOpenFor.current !== instance.cli) {
      setOpen(false);
    }
    wasOpenFor.current = instance.cli ?? null;
  }, [instance.cli]);

  const reset = () => {
    if (switching || updating) return;
    setSwitching(true);
    setError(null);
    setProgram(instance.instanceId, "")
      .then(() => refreshInstances())
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setSwitching(false));
  };

  const updateClaude = () => {
    if (switching || updating) return;
    setUpdating(true);
    setUpdatedVersion(null);
    setError(null);
    update(instance.instanceId)
      .then(async ({ version }) => {
        setUpdatedVersion(version);
        await refreshInstances();
      })
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setUpdating(false));
  };

  const path = instance.cli ?? instance.cliDefault;
  return (
    <Card label={t("engines.library.advanced")}>
      <ItemRow title={t("settings.s2.engine.program")} hint={[path, instance.snapshot.version].filter(Boolean).join(" · ") || t("settings.s2.engine.programDefault")}>
        {instance.driverKind === "claudeAgent" && (
          <button type="button" className="ui-button" onClick={updateClaude} disabled={switching || updating}>
            <SteadyLabel words={[t("engines.updating"), t("engines.updateClaude")]}>{updating ? t("engines.updating") : t("engines.updateClaude")}</SteadyLabel>
          </button>
        )}
        {instance.cli && (
          <button type="button" className="ui-button" onClick={reset} disabled={switching || updating}>
            <SteadyLabel words={[t("engines.resetting"), t("engines.reset")]}>{switching ? t("engines.resetting") : t("engines.reset")}</SteadyLabel>
          </button>
        )}
      </ItemRow>
      <NavRow data-settings-open="engine-cli" title={t("engines.setCli")} hint={t("settings.s2.engine.setCliHint")} disabled={updating} onClick={() => setOpen(true)} />
      {updatedVersion && <NoteRow>{t("engines.claudeUpdated", { version: updatedVersion })}</NoteRow>}
      {error && <NoteRow tone="danger">{error}</NoteRow>}
      <AnimatePresence>{open && (
        <CustomPicker key="custom-picker"
          instance={instance}
          cliDefault={instance.cliDefault}
          onClose={() => setOpen(false)}
          onSaved={refreshInstances}
        />
      )}</AnimatePresence>
    </Card>
  );
}

function AntigravityAccountAction({ instance, action }: { instance: InstanceInfo; action: "remove" | "signOut" }) {
  const { removeAccount, signOut } = useAiAppActions();
  const { state, dispatch } = useStore();
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = action === "remove";
  const usedBy = remove ? state.bots.filter((bot) => bot.modelSelection.instanceId === instance.instanceId).length : 0;
  const label = t(remove ? "accounts.remove" : "accounts.signOut");
  const run = async () => {
    setConfirming(false);
    setRunning(true);
    setError(null);
    try {
      const { instances } = await (remove ? removeAccount : signOut)(instance.instanceId);
      dispatch({ type: "instances", instances });
    } catch (cause) {
      setError(friendlyError(cause));
    } finally {
      setRunning(false);
    }
  };
  return <>
    <ItemRow title={instance.displayName}
      hint={usedBy > 0 ? t("accounts.inUse", { count: String(usedBy) }) : undefined}>
      <button type="button" className={remove ? "ui-button ui-button-danger" : "ui-button"} disabled={running || usedBy > 0} onClick={() => setConfirming(true)}>
        <SteadyLabel words={[label]}>{running ? <Loader2 size={13} className="animate-spin" /> : label}</SteadyLabel>
      </button>
    </ItemRow>
    {error && <NoteRow tone="danger">{error}</NoteRow>}
    <ConfirmDialog open={confirming} art={<KeyRound size={24} className="text-ink-secondary" />} title={t(remove ? "accounts.removeTitle" : "accounts.signOutTitle", { name: instance.displayName })}
      body={t(remove ? "confirm.accountRemove" : "confirm.signOutStopsWork")}
      confirmLabel={label} tone="neutral" pending={running} onCancel={() => { if (!running) setConfirming(false); }} onConfirm={() => void run()} />
  </>;
}

export function FoundProvider({ instance }: { instance: InstanceInfo }) {
  const { takeFound } = useAiAppActions();
  const { refreshInstances } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!instance.found || instance.unknownDriver) return null;
  const use = () => {
    setBusy(true);
    setError(null);
    takeFound(instance.instanceId)
      .then(() => refreshInstances())
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setBusy(false));
  };
  return (
    <Card>
      <ItemRow title={t("engines.found.title")} hint={t("engines.found.hint", { name: instance.displayName })}>
        <button type="button" className="ui-button ui-button-primary" data-use-found={instance.instanceId} disabled={busy} onClick={use}>
          <SteadyLabel words={[t("engines.found.using"), t("engines.found.use")]}>{busy ? t("engines.found.using") : t("engines.found.use")}</SteadyLabel>
        </button>
      </ItemRow>
      {error && <NoteRow tone="danger">{error}</NoteRow>}
    </Card>
  );
}

export function DisconnectProvider({ instance }: { instance: InstanceInfo }) {
  const { hide, signOut: signOutOf } = useAiAppActions();
  const { refreshInstances } = useStore();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signsOut = instance.authentication?.signOut === true && instance.snapshot.authenticated === true;
  const disconnect = async (signOut: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (signOut) await signOutOf(instance.instanceId);
      await hide(instance.instanceId);
      setConfirming(false);
      await Promise.resolve(refreshInstances({ onlyEngine: instance.instanceId })).catch(() => {});
    } catch (cause) {
      setConfirming(false);
      setError(friendlyError(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <ItemRow title={t("engines.disconnect")} hint={t("engines.disconnectHint")}>
        <button type="button" className="ui-button" data-disconnect-engine={instance.instanceId} aria-label={t("engines.disconnectName", { name: instance.displayName })}
          disabled={busy} onClick={() => setConfirming(true)}>
          {t("engines.disconnect")}
        </button>
      </ItemRow>
      {error && <NoteRow tone="danger">{error}</NoteRow>}
      <ConfirmDialog open={confirming} title={t("engines.disconnectTitle", { name: instance.displayName })}
        body={t(signsOut ? "engines.disconnectSignOutBody" : "engines.disconnectBody", { name: instance.displayName })}
        confirmLabel={t("engines.disconnect")} tone="neutral" pending={busy}
        alternative={signsOut ? { label: t("engines.disconnectKeepSignIn"), onClick: () => void disconnect(false) } : undefined}
        onCancel={() => { if (!busy) setConfirming(false); }} onConfirm={() => void disconnect(signsOut)} />
    </Card>
  );
}

function EngineRow({ instance, autoSignIn = false, onAutoSignIn, onAntigravityAdded }: {
  instance: InstanceInfo;
  autoSignIn?: boolean;
  onAutoSignIn?: () => void;
  onAntigravityAdded?: (instanceId: string) => void;
}) {
  const { open } = useSubPage();
  const signedIn = engineReady(instance) && instance.snapshot.authenticated === true && (
    instance.authentication?.method === "device-code" ? t(DEVICE_SIGN_IN_COPY[deviceSignInProvider(instance.driverKind)].connectedAccount)
      : instance.authentication?.method === "paste-code" && instance.driverKind === "claudeAgent" ? t("engineSetup.claude.connectedAccount") : null);
  return (
    <EngineCard instance={instance}>
      <FoundProvider instance={instance} />
      {!engineReady(instance) && <EngineSetup instance={instance} intent={instance.access === "custom" ? "inject" : "cloud"} rows autoSignIn={autoSignIn} onAutoSignIn={onAutoSignIn} />}
      {engineReady(instance) && <ApiKeyEngineManage instance={instance} />}
      {engineReady(instance) && <AppCopyNotice instance={instance} className="px-3.5" />}
      {(signedIn || instance.snapshot.update || instance.snapshot.warning) && (
        <Card>
          {signedIn && <ItemRow title={signedIn} value={<Check size={13} className="text-success" aria-label={t("onboarding.engines.ready")} />} />}
          {instance.snapshot.update && <EngineUpdateNotice update={instance.snapshot.update} instance={instance} />}
          {instance.snapshot.warning && <EngineWarningNotice warning={instance.snapshot.warning} />}
        </Card>
      )}
      {instance.freeUpSpace && <AntigravityFreeSpace instance={instance} />}
      {instance.driverKind === "antigravityAgent" && (
        <Card>
          {instance.snapshot.authenticated && <ItemRow title={instance.snapshot.account?.email ?? t("engineSetup.antigravity.emailUnavailable")} />}
          <AddAccount label={t("engineSetup.antigravity.addAccount")} endpoint="/api/instances/antigravity-accounts" extra={{ sourceInstanceId: instance.instanceId }}
            onAdded={(instanceId, displayName) => {
              onAntigravityAdded?.(instanceId);
              open(`engine:${instanceId}`, displayName);
            }} />
          {instance.snapshot.authenticated === true && instance.authentication?.signOut === true && <AntigravityAccountAction instance={instance} action="signOut" />}
          {instance.instanceId.startsWith("antigravity-") && <AntigravityAccountAction instance={instance} action="remove" />}
        </Card>
      )}
      <EngineAdvanced instance={instance} />
      <DisconnectProvider instance={instance} />
    </EngineCard>
  );
}

function simpleStatus(instance: InstanceInfo, ready: boolean, disconnected: boolean): string {
  const email = instance.snapshot.authenticated === true ? instance.snapshot.account?.email : undefined;
  if (instance.unknownDriver) return t("settings.simple.ai.unknownDriver");
  if (ready && instance.found) return t("engines.found.status");
  if (ready) return email ? t("settings.simple.ai.connectedAs", { email }) : t("settings.simple.ai.connected");
  return t(disconnected ? "model.picker.disconnectedStatus" : "settings.simple.ai.connect");
}

type ModelsRefresh = { state: "running" } | { state: "done"; added: number } | { state: "failed"; reason: string };

function modelIds(instances: readonly InstanceInfo[]): Set<string> {
  return new Set(instances.flatMap((instance) => instance.models.options.map((option) => `${instance.instanceId}\n${option.id}`)));
}

function RefreshModels({ engines }: { engines: InstanceInfo[] }) {
  const { refreshModels } = useAiAppActions();
  const { state, dispatch } = useStore();
  const [refresh, setRefresh] = useState<ModelsRefresh | null>(null);
  const run = async () => {
    setRefresh({ state: "running" });
    const before = modelIds(state.instances);
    try {
      const { instances, failed } = await refreshModels(engines.map((engine) => engine.instanceId));
      dispatch({ type: "instances", instances });
      if (failed.length) {
        const names = engines.filter((engine) => failed.includes(engine.instanceId)).map((engine) => engine.displayName);
        setRefresh({ state: "failed", reason: t("models.refresh.failed", { names: new Intl.ListFormat(undefined, { type: "conjunction" }).format(names) }) });
        return;
      }
      setRefresh({ state: "done", added: [...modelIds(instances)].filter((id) => !before.has(id)).length });
    } catch (cause) {
      setRefresh({ state: "failed", reason: friendlyError(cause) });
    }
  };
  const running = refresh?.state === "running";
  return (
    <div className="flex min-w-0 items-center gap-2">
      {refresh?.state === "done" && (
        <span role="status" data-models-refresh-result="" className="truncate text-[12px] leading-4 text-ink-tertiary">
          {refresh.added === 0 ? t("models.refresh.upToDate") : refresh.added === 1 ? t("models.refresh.newOne") : t("models.refresh.newMany", { count: refresh.added })}
        </span>
      )}
      {refresh?.state === "failed" && <span role="alert" className="truncate text-[12px] leading-4 text-danger" title={refresh.reason}>{refresh.reason}</span>}
      <LabelAction data-panel-action="refresh-models" disabled={running || !engines.length} onClick={() => void run()}>
        <span className="flex items-center gap-1.5">
          <RefreshCw size={13} aria-hidden="true" className={cn(running && "animate-spin")} />
          <SteadyLabel words={[t("models.refresh.running"), t("models.refresh")]}>{running ? t("models.refresh.running") : t("models.refresh")}</SteadyLabel>
        </span>
      </LabelAction>
    </div>
  );
}

function useAiCardPlaces(instances: readonly InstanceInfo[]) {
  const elsewhere = useOtherDevice() !== null;
  const [cached] = useState(() => elsewhere ? new Set<AiTileId>() : readConnectedCache());
  const cards = aiCardTiles(instances);
  const { shown: connected } = connectedCards(cards, (card) => engineReady(card.instance), cached);
  const [connectedAtOpen, setConnectedAtOpen] = useState<ReadonlySet<AiTileId> | null>(null);
  if (connectedAtOpen === null && cards.length) setConnectedAtOpen(connected);
  const listed = new Set([...connected].filter((id) => (connectedAtOpen ?? connected).has(id)));
  return { cards, listed };
}

function EnginePages({ rows, isReady, renderEngine }: {
  rows: InstanceInfo[];
  isReady: (instance: InstanceInfo) => boolean;
  renderEngine: (instance: InstanceInfo) => ReactNode;
}) {
  const { state } = useStore();
  const { at, open, back } = useSubPage();
  const connectedBefore = useConnectedBefore();
  const { cards, listed } = useAiCardPlaces(state.instances);
  const [reconnected, setReconnected] = useState<ReadonlySet<string>>(NONE);
  const shown = at?.startsWith("engine:") ? rows.find((instance) => `engine:${instance.instanceId}` === at) : undefined;
  const gone = Boolean(at?.startsWith("engine:")) && !shown;
  const backOnce = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!gone || backOnce.current === at) return;
    backOnce.current = at;
    back();
  }, [gone, at, back]);
  if (gone) return null;
  if (shown) return <div data-simple-engine={shown.instanceId} className="flex flex-col gap-5">{renderEngine(shown)}</div>;

  const sameAi = (one: InstanceInfo, other: InstanceInfo) => one === other || (accountGroupOf(one) !== null && accountGroupOf(one) === accountGroupOf(other));
  const above = rows.filter((instance) => !reconnected.has(instance.instanceId));
  const yours = above.filter((instance) => {
    const card = cards.find((one) => one.candidates.some((candidate) => sameAi(candidate, instance)));
    if (!card) return isReady(instance);
    return listed.has(card.id) && (isReady(instance) || (!engineReady(card.instance) && sameAi(card.instance, instance)));
  });
  const others = above.filter((instance) => !isReady(instance) && !cards.some((card) => sameAi(card.instance, instance)));
  const leaveOut = new Set(cards.filter((card) => listed.has(card.id) || reconnected.has(card.instance.instanceId)).map((card) => card.id));
  const openEngine = (instance: InstanceInfo) => { const { page, title } = enginePageOf(state.instances, instance); open(page, title); };
  const row = (instance: InstanceInfo, value: string) => (
    <NavRow
      key={instance.instanceId}
      data-panel-page={`engine:${instance.instanceId}`}
      leading={<InstanceProviderMark instance={instance} size={16} />}
      title={<span className="block truncate">{instance.displayName}</span>}
      value={value}
      onClick={() => open(`engine:${instance.instanceId}`, instance.displayName)}
    />
  );
  if (at === "more-engines") return <Card>{others.map((instance) => row(instance, simpleStatus(instance, false, disconnectedAi(instance, connectedBefore))))}</Card>;
  const moreTitle = t("settings.simple.ai.more");
  const someOthers = new Intl.ListFormat(activeLocale(), { type: "conjunction" }).format([...others].sort((one, other) => Number(one.access === "api") - Number(other.access === "api")).slice(0, 3).map((instance) => instance.displayName));
  return (
    <>
      {yours.length > 0 && (
        <Card label={t("settings.simple.ai.yours")} action={<RefreshModels engines={yours.filter(isReady)} />}>
          {yours.map((instance) => row(instance, isReady(instance) ? simpleStatus(instance, true, false) : t("common.checking")))}
        </Card>
      )}
      {(cards.length > leaveOut.size || others.length > 0) && (
        <Card label={t("onboarding.meet.connectAi")} data-settings-block="connect-ai">
          {cards.length > leaveOut.size && <div className="p-2"><AiCards tested={null} leaveOut={leaveOut} onManage={openEngine} /></div>}
          {others.length > 0 && <NavRow data-panel-page="more-engines" title={moreTitle} hint={t("settings.simple.ai.more.hint", { names: someOthers })} onClick={() => open("more-engines", moreTitle)} />}
        </Card>
      )}
      <HiddenEngines onReconnected={setReconnected} />
    </>
  );
}

const NONE: ReadonlySet<string> = new Set();

export function HiddenEngines({ onReconnected }: { onReconnected?: (ids: ReadonlySet<string>) => void }) {
  const { refreshInstances } = useStore();
  const { value, failed, askAgain } = useHiddenAis();
  const { remove, failed: notRemoved } = useHiddenAiRemovals();
  const { bringBack } = useAiAppActions();
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<HiddenAi | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [back, setBack] = useState<ReadonlySet<string>>(NONE);
  const rows = useSteadyRows(value?.instances ?? [], (entry) => entry.instanceId, back);
  useEffect(() => { onReconnected?.(back); }, [onReconnected, back]);
  useEffect(() => () => onReconnected?.(NONE), [onReconnected]);
  if (rows.length === 0) return failed ? <Card><LoadFailedRow text={t("engines.disconnected.failed")} onRetry={() => void askAgain()} /></Card> : null;
  const unhide = (instanceId: string) => {
    setBusy(instanceId);
    setError(null);
    bringBack(instanceId)
      .then(() => {
        setBack((ids) => new Set([...ids, instanceId]));
        return refreshInstances();
      })
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setBusy(null));
  };
  const removeAsked = async ({ instanceId }: HiddenAi) => {
    setRemoving(null);
    setBusy(instanceId);
    setError(null);
    if (await remove(instanceId)) await refreshInstances();
    setBusy(null);
  };
  const problem = error ?? rows.map((entry) => notRemoved(entry.instanceId)).find(Boolean);
  return (
    <div data-hidden-engines="" className="contents"><Card label={t("engines.disconnected.title", { count: String(rows.filter((entry) => !back.has(entry.instanceId)).length) })} footnote={t("engines.disconnected.hint")}
      action={failed && <LabelAction onClick={() => void askAgain()}>{t("common.notRefreshed")}</LabelAction>}>
      {rows.map((entry) => back.has(entry.instanceId) ? <ItemRow key={entry.instanceId} title={entry.displayName} value={<span role="status">{t("chat.line.reconnected")}</span>} /> : (
        <ItemRow key={entry.instanceId} title={entry.displayName}>
          <div className="flex items-center gap-2">
            {entry.removable && (
              <button type="button" className="ui-button ui-button-danger" data-remove-engine={entry.instanceId} disabled={busy !== null} onClick={() => setRemoving(entry)}>
                {t("accounts.remove")}
              </button>
            )}
            <button type="button" className="ui-button" data-unhide-engine={entry.instanceId} disabled={busy !== null} onClick={() => unhide(entry.instanceId)}>
              <SteadyLabel words={[t("engines.reconnecting"), t("engines.reconnect")]}>{busy === entry.instanceId ? t("engines.reconnecting") : t("engines.reconnect")}</SteadyLabel>
            </button>
          </div>
        </ItemRow>
      ))}
      {problem && <NoteRow tone="danger">{problem}</NoteRow>}
    </Card>
    <ConfirmDialog open={removing !== null} art={<KeyRound size={24} className="text-ink-secondary" />} title={t("accounts.removeTitle", { name: removing?.displayName ?? "" })}
      body={t("confirm.accountRemove")} confirmLabel={t("accounts.remove")} tone="neutral"
      onCancel={() => setRemoving(null)} onConfirm={() => { if (removing) void removeAsked(removing); }} /></div>
  );
}

function listedEngines(instances: readonly InstanceInfo[]): InstanceInfo[] {
  return instances.filter((i) => i.cli !== undefined || i.cliDefault !== undefined || i.snapshot.state === "unavailable" || isApiKeyEngine(i));
}

export function enginePageOf(instances: readonly InstanceInfo[], instance: InstanceInfo): { page: string; title: string } {
  const group = accountGroupOf(instance);
  const row = (group && listedEngines(instances).find((each) => accountGroupOf(each) === group)) || instance;
  return { page: `engine:${row.instanceId}`, title: row.displayName };
}

export function EnginesSettings() {
  const { state } = useStore();
  const [autoSignInId, setAutoSignInId] = useState<string | null>(null);
  const { order: aiOrder } = useAiOrder();
  useEffect(() => forgetAppCopySwitches, []);
  const listed = listedEngines(state.instances);
  const groups = new Map<AccountGroup, InstanceInfo[]>();
  for (const instance of listed) {
    const group = accountGroupOf(instance);
    if (group) groups.set(group, [...groups.get(group) ?? [], instance]);
  }
  const groupOf = (instance: InstanceInfo) => {
    const group = accountGroupOf(instance);
    return group && groups.get(group)?.[0] === instance ? group : null;
  };
  const rows = inAiOrder(listed.filter((instance) => !accountGroupOf(instance) || groupOf(instance)), aiOrder);
  const isReady = (instance: InstanceInfo) => { const group = groupOf(instance); return group ? groups.get(group)!.some(engineReady) : engineReady(instance); };
  const renderEngine = (instance: InstanceInfo) => {
    const group = groupOf(instance);
    return group
      ? <>
        <FoundProvider instance={instance} />
        <AccountsCard group={group} accounts={groups.get(group)!}
          advanced={<><EngineAdvanced instance={instance} /><DisconnectProvider instance={instance} /></>} />
      </>
      : <EngineRow instance={instance}
        autoSignIn={autoSignInId === instance.instanceId}
        onAutoSignIn={() => setAutoSignInId((current) => current === instance.instanceId ? null : current)}
        onAntigravityAdded={setAutoSignInId} />;
  };

  return <EnginePages rows={rows} isReady={isReady} renderEngine={renderEngine} />;
}
