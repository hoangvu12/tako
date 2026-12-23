import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import { Check, KeyRound, Loader2, Plus, RefreshCw } from "../icons";

import { ApiError, api, useStore, type InstanceInfo } from "@/state/store";
import { EngineCard, EngineSections, RefreshEngines, engineReady } from "./EngineLibrary";
import { disconnectedAi, useConnectedBefore } from "@/lib/ai-connected-before";
import { cn } from "@/lib/cn";
import { inAiOrder, useAiOrder } from "@/lib/ai-order";
import { t } from "@/lib/i18n";
import { ApiKeyEngineManage, EngineSetup, EngineUpdateNotice, EngineWarningNotice, isApiKeyEngine } from "./EngineSetup";
import { AppCopyNotice } from "./EngineAppCopy";
import { forgetAppCopySwitches } from "@/state/engine-install";
import { AccountsCard, AddAccount, accountGroupOf, accountsReady, type AccountGroup } from "./EngineAccounts";
import { DEVICE_SIGN_IN_COPY, deviceSignInProvider } from "./DeviceSignIn";
import { AntigravityFreeSpace } from "./AntigravityFreeSpace";
import { CacheKeepWarmSettings } from "./CacheKeepWarmSettings";
import { ConfirmDialog } from "./ConfirmDialog";
import { Select } from "./Select";
import { Card, FormDialog, FormField, ItemRow, LabelAction, NavRow, NoteRow, useSubPage } from "./ListRows";
import { textFieldCls } from "./ui/GrokDialog";
import { SteadyLabel } from "./ui/SteadyLabel";
import { useSteadyRows } from "@/lib/use-steady-rows";
import { InstanceProviderMark } from "./ProviderIcons";
import { OtherOpenAiCompatServers } from "./OpenAiCompatServers";
import { friendlyError } from "@/lib/plain-error";
import { LoadFailedRow } from "./usage/LoadFailedRow";

const RowsCard = Card;

interface ProbeResult {
  ok: boolean;
  version?: string;
  message?: string;
}

function CustomPicker({ instance, cliDefault, onClose, onSaved }: {
  instance: InstanceInfo;
  cliDefault?: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [candidates, setCandidates] = useState<string[] | null>(instance.cliCandidates ?? null);
  // Starts empty: a select whose value names a missing option shows the placeholder yet still holds that value.
  const [selected, setSelected] = useState<string>("");
  const [manual, setManual] = useState<string>(
    instance.cli && !(instance.cliCandidates ?? []).includes(instance.cli) ? instance.cli : "",
  );
  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fetchedRef = useRef(false);

  useEffect(() => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;
    api(`/api/cli-candidates?name=${encodeURIComponent(cliDefault ?? "")}`)
      .then(({ candidates: found }: { candidates: string[] }) => {
        setCandidates(found);
        if (!instance.cli) return;
        if (found.includes(instance.cli)) setSelected(instance.cli);
        else setManual(instance.cli);
      })
      .catch(() => setCandidates((prev) => prev ?? []));
  }, [cliDefault, instance.cli]);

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
    const committed = value;
    api(`/api/instances/${encodeURIComponent(instance.instanceId)}`, {
      method: "PATCH",
      body: JSON.stringify({ cli: committed }),
    })
      .then(() => Promise.resolve(onSaved()).catch(() => {}))
      .then(onClose)
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setSaving(false));
  };

  const save = () => {
    if (busy || !value || !dirty) return;
    setProbing(true);
    setError(null);
    api("/api/cli-test", {
      method: "POST",
      body: JSON.stringify({ cli: value, driver: instance.driverKind }),
    })
      .then((result: ProbeResult) => {
        setProbe(result);
        if (result.ok) persist();
      })
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setProbing(false));
  };

  // a failed test can still be kept: the dialog's Save becomes Save anyway, and editing the path clears the verdict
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
      {candidates !== null && candidates.length > 0 && (
        <FormField label={t("settings.s2.engine.detected")}>
          <Select
            className="w-full font-mono"
            value={manual.trim() ? "" : selected}
            onChange={(e) => {
              setSelected(e.target.value);
              setManual("");
            }}
            aria-label={t("engines.detectedAria", { name: instance.displayName })}
            disabled={busy}
          >
            <option value="">{t("engines.selectBinary")}</option>
            {candidates.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </Select>
        </FormField>
      )}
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

/** The executable behind an engine: its path, Claude's self-update, and a reset to the default. */
function EngineAdvanced({ instance }: { instance: InstanceInfo }) {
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
    api(`/api/instances/${encodeURIComponent(instance.instanceId)}`, {
      method: "PATCH",
      body: JSON.stringify({ cli: "" }),
    })
      .then(() => Promise.resolve(refreshInstances()).catch(() => {}))
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setSwitching(false));
  };

  const updateClaude = () => {
    if (switching || updating) return;
    setUpdating(true);
    setUpdatedVersion(null);
    setError(null);
    api(`/api/instances/${encodeURIComponent(instance.instanceId)}/claude-update`, {
      method: "POST",
      body: JSON.stringify({}),
    })
      .then(async ({ version }: { version: string }) => {
        setUpdatedVersion(version);
        await Promise.resolve(refreshInstances()).catch(() => {});
      })
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setUpdating(false));
  };

  const path = instance.cli ?? instance.cliDefault;
  return (
    <RowsCard label={t("engines.library.advanced")}>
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
    </RowsCard>
  );
}

/** Remove drops an added account; Sign out forgets a signed-in account's Google sign-in, the first one too. */
function AntigravityAccountAction({ instance, action }: { instance: InstanceInfo; action: "remove" | "signOut" }) {
  const { state, dispatch, refreshInstances } = useStore();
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
      const path = `/api/instances/${encodeURIComponent(instance.instanceId)}${remove ? "" : "/auth/sign-out"}`;
      const { instances } = await api(path, { method: remove ? "DELETE" : "POST" });
      if (Array.isArray(instances)) dispatch({ type: "instances", instances });
      else await refreshInstances();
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

/** A provider dusk bot found here by itself: it is offered, never used, until the person says so. */
export function FoundProvider({ instance }: { instance: InstanceInfo }) {
  const { refreshInstances } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!instance.found || instance.unknownDriver) return null;
  const use = () => {
    setBusy(true);
    setError(null);
    api(`/api/instances/${encodeURIComponent(instance.instanceId)}`, { method: "PATCH", body: JSON.stringify({ chosen: true }) })
      .then(() => Promise.resolve(refreshInstances()).catch(() => {}))
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setBusy(false));
  };
  return (
    <RowsCard>
      <ItemRow title={t("engines.found.title")} hint={t("engines.found.hint", { name: instance.displayName })}>
        <button type="button" className="ui-button ui-button-primary" data-use-found={instance.instanceId} disabled={busy} onClick={use}>
          <SteadyLabel words={[t("engines.found.using"), t("engines.found.use")]}>{busy ? t("engines.found.using") : t("engines.found.use")}</SteadyLabel>
        </button>
      </ItemRow>
      {error && <NoteRow tone="danger">{error}</NoteRow>}
    </RowsCard>
  );
}

/** Out of every list and every automatic choice until Reconnect; bots on it move to another AI. Where dusk bot can sign
 * out of it, Disconnect does that too, so a signed-in app on this computer cannot bring it back; Keep sign-in only hides it. */
export function DisconnectProvider({ instance }: { instance: InstanceInfo }) {
  const { refreshInstances } = useStore();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const path = `/api/instances/${encodeURIComponent(instance.instanceId)}`;
  const signsOut = instance.authentication?.signOut === true && instance.snapshot.authenticated === true;
  const disconnect = async (signOut: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (signOut) await api(`${path}/auth/sign-out`, { method: "POST" });
      await api(path, { method: "PATCH", body: JSON.stringify({ hidden: true }) });
      setConfirming(false);
      await Promise.resolve(refreshInstances()).catch(() => {});
    } catch (cause) {
      setConfirming(false);
      setError(friendlyError(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <RowsCard>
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
    </RowsCard>
  );
}

function EngineRow({ instance, bare = false, autoSignIn = false, onAutoSignIn, onAntigravityAdded }: {
  instance: InstanceInfo;
  bare?: boolean;
  autoSignIn?: boolean;
  onAutoSignIn?: () => void;
  onAntigravityAdded?: (instanceId: string) => void;
}) {
  const { open } = useSubPage();
  const signedIn = engineReady(instance) && instance.snapshot.authenticated === true && (
    instance.authentication?.method === "device-code" ? t(DEVICE_SIGN_IN_COPY[deviceSignInProvider(instance.driverKind)].connectedAccount)
      : instance.authentication?.method === "paste-code" && instance.driverKind === "claudeAgent" ? t("engineSetup.claude.connectedAccount") : null);
  return (
    <EngineCard instance={instance} bare={bare}>
      <FoundProvider instance={instance} />
      {!engineReady(instance) && <EngineSetup instance={instance} intent={instance.access === "custom" ? "inject" : "cloud"} unframed rows={bare} autoSignIn={bare && autoSignIn} onAutoSignIn={onAutoSignIn} />}
      {engineReady(instance) && <ApiKeyEngineManage instance={instance} rows={bare} />}
      {/* The setup panel that first said so is gone once the engine is Ready. */}
      {engineReady(instance) && <AppCopyNotice instance={instance} className={bare ? "px-3.5" : undefined} />}
      {(signedIn || instance.snapshot.update || instance.snapshot.warning) && (
        <RowsCard>
          {signedIn && <ItemRow title={signedIn} value={<Check size={13} className="text-success" aria-label={t("onboarding.engines.ready")} />} />}
          {instance.snapshot.update && <EngineUpdateNotice update={instance.snapshot.update} instance={instance} quiet rows />}
          {instance.snapshot.warning && <EngineWarningNotice warning={instance.snapshot.warning} rows />}
        </RowsCard>
      )}
      {instance.freeUpSpace && <AntigravityFreeSpace instance={instance} />}
      {instance.driverKind === "antigravityAgent" && (
        <RowsCard>
          {instance.snapshot.authenticated && <ItemRow title={instance.snapshot.account?.email ?? t("engineSetup.antigravity.emailUnavailable")} />}
          <AddAccount label={t("engineSetup.antigravity.addAccount")} endpoint="/api/instances/antigravity-accounts" extra={{ sourceInstanceId: instance.instanceId }}
            onAdded={(instanceId, displayName) => {
              if (!bare) return;
              onAntigravityAdded?.(instanceId);
              open(`engine:${instanceId}`, displayName);
            }} />
          {instance.snapshot.authenticated === true && instance.authentication?.signOut === true && <AntigravityAccountAction instance={instance} action="signOut" />}
          {instance.instanceId.startsWith("antigravity-") && <AntigravityAccountAction instance={instance} action="remove" />}
        </RowsCard>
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

const CUSTOM_PROVIDER_PAGE = "custom-provider";

type ModelsRefresh = { state: "running" } | { state: "done"; added: number } | { state: "failed"; reason: string };

function modelIds(instances: readonly InstanceInfo[]): Set<string> {
  return new Set(instances.flatMap((instance) => instance.models.options.map((option) => `${instance.instanceId}\n${option.id}`)));
}

function RefreshModels({ engines }: { engines: InstanceInfo[] }) {
  const { state, dispatch } = useStore();
  const [refresh, setRefresh] = useState<ModelsRefresh | null>(null);
  const run = async () => {
    setRefresh({ state: "running" });
    const before = modelIds(state.instances);
    try {
      const { instances, failed } = await api<{ instances: InstanceInfo[]; failed: string[] }>("/api/instances/refresh-models", {
        method: "POST", body: JSON.stringify({ instanceIds: engines.map((engine) => engine.instanceId) }),
      });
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
        <span className="inline-flex items-center gap-1.5">
          <RefreshCw size={13} aria-hidden="true" className={cn(running && "animate-spin")} />
          <SteadyLabel words={[t("models.refresh.running"), t("models.refresh")]}>{running ? t("models.refresh.running") : t("models.refresh")}</SteadyLabel>
        </span>
      </LabelAction>
    </div>
  );
}

function SimpleEngines({ rows, isReady, renderEngine, more }: {
  rows: InstanceInfo[];
  isReady: (instance: InstanceInfo) => boolean;
  renderEngine: (instance: InstanceInfo, bare?: boolean) => ReactNode;
  more: { id: string; open: boolean; onToggle: () => void };
}) {
  const { at, open, back } = useSubPage();
  const connectedBefore = useConnectedBefore();
  const disconnected = (instance: InstanceInfo) => !isReady(instance) && disconnectedAi(instance, connectedBefore);
  const [reconnected, setReconnected] = useState<ReadonlySet<string>>(NONE);
  const above = rows.filter((instance) => !reconnected.has(instance.instanceId));
  const featured = above.filter((instance) => isReady(instance) || instance.authentication !== undefined || disconnected(instance));
  const others = above.filter((instance) => !featured.includes(instance));
  const shown = at?.startsWith("engine:") ? rows.find((instance) => `engine:${instance.instanceId}` === at) : undefined;
  const gone = Boolean(at?.startsWith("engine:")) && !shown;
  const backOnce = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!gone || backOnce.current === at) return;
    backOnce.current = at;
    back();
  }, [gone, at, back]);
  if (gone) return null;
  if (shown) return <div data-simple-engine={shown.instanceId} className="flex flex-col gap-5">{renderEngine(shown, true)}</div>;
  if (at === CUSTOM_PROVIDER_PAGE) return <Card><OtherOpenAiCompatServers /></Card>;
  // the panel's row: the provider's mark and name, its status on the right, a chevron to its page
  const row = (instance: InstanceInfo) => (
    <NavRow
      key={instance.instanceId}
      data-panel-page={`engine:${instance.instanceId}`}
      leading={<InstanceProviderMark instance={instance} size={16} />}
      title={<span className="block truncate">{instance.displayName}</span>}
      value={simpleStatus(instance, isReady(instance), disconnected(instance))}
      onClick={() => open(`engine:${instance.instanceId}`, instance.displayName)}
    />
  );
  if (at === "more-engines") return <Card>{others.map(row)}</Card>;
  void more;
  return (
    <>
      <Card label={t("settings.simple.ai.yours")} action={<RefreshModels engines={featured.filter(isReady)} />}>
        {featured.map(row)}
        {others.length > 0 && (
          <NavRow data-panel-page="more-engines" title={t("settings.simple.ai.more", { count: String(others.length) })}
            onClick={() => open("more-engines", t("settings.simple.ai.more", { count: String(others.length) }))} />
        )}
        <NavRow data-panel-page={CUSTOM_PROVIDER_PAGE} icon={Plus} title={t("settings.simple.ai.custom")}
          onClick={() => open(CUSTOM_PROVIDER_PAGE, t("settings.simple.ai.custom"))} />
      </Card>
      <HiddenEngines onReconnected={setReconnected} />
    </>
  );
}

const NONE: ReadonlySet<string> = new Set();

type HiddenEngine = { instanceId: string; displayName: string; removable?: boolean };

/** Providers someone disconnected: listed apart, each one click from coming back, and one they added can be removed.
 * One that came back keeps its row here until the page closes; `onReconnected` names those rows. */
export function HiddenEngines({ onReconnected }: { onReconnected?: (ids: ReadonlySet<string>) => void }) {
  const { state, refreshInstances } = useStore();
  const [hidden, setHidden] = useState<HiddenEngine[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<HiddenEngine | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [back, setBack] = useState<ReadonlySet<string>>(NONE);
  const rows = useSteadyRows(hidden, (entry) => entry.instanceId, back);
  useEffect(() => { onReconnected?.(back); }, [onReconnected, back]);
  useEffect(() => () => onReconnected?.(NONE), [onReconnected]);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    api<{ instances?: HiddenEngine[] } | undefined>("/api/instances/hidden")
      .then((result) => { if (alive) setHidden(Array.isArray(result?.instances) ? result.instances : []); })
      .catch((cause: unknown) => {
        const olderServerWithoutTheList = cause instanceof ApiError && cause.status === 404;
        if (alive && !olderServerWithoutTheList) setFailed(true);
      });
    return () => { alive = false; };
  }, [state.instances, attempt]);
  if (rows.length === 0) return failed ? <Card><LoadFailedRow text={t("engines.disconnected.failed")} onRetry={() => setAttempt((n) => n + 1)} /></Card> : null;
  const unhide = (instanceId: string) => {
    setBusy(instanceId);
    setError(null);
    api(`/api/instances/${encodeURIComponent(instanceId)}`, { method: "PATCH", body: JSON.stringify({ hidden: false }) })
      .then(() => {
        setBack((ids) => new Set([...ids, instanceId]));
        return Promise.resolve(refreshInstances()).catch(() => {});
      })
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setBusy(null));
  };
  const remove = (entry: HiddenEngine) => {
    setRemoving(null);
    setBusy(entry.instanceId);
    setError(null);
    api(`/api/instances/${encodeURIComponent(entry.instanceId)}`, { method: "DELETE" })
      .then(() => {
        setHidden((rows) => rows.filter((row) => row.instanceId !== entry.instanceId));
        return Promise.resolve(refreshInstances()).catch(() => {});
      })
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setBusy(null));
  };
  return (
    <div data-hidden-engines="" className="contents"><Card label={t("engines.disconnected.title", { count: String(rows.filter((entry) => !back.has(entry.instanceId)).length) })} footnote={t("engines.disconnected.hint")}>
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
      {error && <NoteRow tone="danger">{error}</NoteRow>}
    </Card>
    <ConfirmDialog open={removing !== null} art={<KeyRound size={24} className="text-ink-secondary" />} title={t("accounts.removeTitle", { name: removing?.displayName ?? "" })}
      body={t("confirm.accountRemove")} confirmLabel={t("accounts.remove")} tone="neutral" pending={false}
      onCancel={() => setRemoving(null)} onConfirm={() => { if (removing) remove(removing); }} /></div>
  );
}

function listedEngines(instances: readonly InstanceInfo[]): InstanceInfo[] {
  return instances.filter((i) => i.cli !== undefined || i.cliDefault !== undefined || i.snapshot.state === "unavailable" || isApiKeyEngine(i));
}

/** The Settings page that shows `instance`: its account group's page (named after the group's first account), or its own. */
export function enginePageOf(instances: readonly InstanceInfo[], instance: InstanceInfo): { page: string; title: string } {
  const group = accountGroupOf(instance);
  const row = (group && listedEngines(instances).find((each) => accountGroupOf(each) === group)) || instance;
  return { page: `engine:${row.instanceId}`, title: row.displayName };
}

export function EnginesSettings({ simple = false, more }: { simple?: boolean; more?: { id: string; open: boolean; onToggle: () => void } }) {
  const { state } = useStore();
  const [autoSignInId, setAutoSignInId] = useState<string | null>(null);
  const { order: aiOrder } = useAiOrder();
  // Leaving Settings ends the "now uses the copy dusk bot installed" lines.
  useEffect(() => forgetAppCopySwitches, []);
  const listed = listedEngines(state.instances);
  // A provider's accounts share one card, which takes the place of its first account.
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
  const isReady = (instance: InstanceInfo) => { const group = groupOf(instance); return group ? accountsReady(groups.get(group)!) : engineReady(instance); };
  const renderEngine = (instance: InstanceInfo, bare = false) => {
    const group = groupOf(instance);
    return group
      ? <>
        {bare && <FoundProvider instance={instance} />}
        <AccountsCard group={group} accounts={groups.get(group)!} bare={bare}
          advanced={<>{!bare && <FoundProvider instance={instance} />}<EngineAdvanced instance={instance} /><DisconnectProvider instance={instance} /></>} />
      </>
      : <EngineRow instance={instance} bare={bare}
        autoSignIn={autoSignInId === instance.instanceId}
        onAutoSignIn={() => setAutoSignInId((current) => current === instance.instanceId ? null : current)}
        onAntigravityAdded={setAutoSignInId} />;
  };

  if (simple && more) return <SimpleEngines rows={rows} isReady={isReady} renderEngine={renderEngine} more={more} />;

  return (
    <div className="flex min-w-0 flex-col gap-6 pb-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-60 space-y-2 px-4">
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">{t("settings.engines.title")}</h1>
          <p className="mt-2 max-w-lg text-[13px] leading-relaxed text-ink-secondary">{t("engines.library.intro")}</p>
        </div>
        <RefreshEngines />
      </div>
      <EngineSections instances={rows} isReady={isReady} renderEngine={renderEngine} />
      <HiddenEngines />
      <CacheKeepWarmSettings />
    </div>
  );
}
