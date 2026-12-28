import { useEffect, useRef, useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { useStore, type InstanceInfo } from "@/state/store";
import { t } from "@/lib/i18n";
import { TextField } from "@/components/atoms/TextField";
import { Button } from "@/components/atoms/Button";
import { Dropdown } from "@/components/molecules/Dropdown";
import { FormDialog, FormField } from "@/components/molecules/FormDialog";
import { ItemRow, NavRow, NoteRow } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { friendlyError } from "@/lib/plain-error";
import { useAiAppActions, useProgramsFound, type ProgramTest } from "@/state/server-data/ai-apps";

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
        <TextField
          value={manual}
          onValueChange={setManual}
          placeholder={candidates?.length ? t("engines.manualPath") : "/absolute/path/to/cli"}
          aria-label={t("engines.customAria", { name: instance.displayName })}
          spellCheck={false}
          disabled={busy}
        />
      </FormField>
      {probe?.ok && probe.version && <p role="status" className="m-0 text-small text-success">{t("engines.testPassed", { version: probe.version })}</p>}
    </FormDialog>
  );
}

export function EngineAdvanced({ instance }: { instance: InstanceInfo }) {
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
          <Button size="row" busy={updating} busyLabel={t("engines.updating")} onClick={updateClaude} disabled={switching || updating}>
            {t("engines.updateClaude")}
          </Button>
        )}
        {instance.cli && (
          <Button size="row" busy={switching} busyLabel={t("engines.resetting")} onClick={reset} disabled={switching || updating}>
            {t("engines.reset")}
          </Button>
        )}
      </ItemRow>
      <NavRow data-settings-open="engine-cli" title={t("engines.setCli")} hint={t("settings.s2.engine.setCliHint")} disabled={updating} onClick={() => setOpen(true)} />
      {updatedVersion && <NoteRow>{t("engines.claudeUpdated", { version: updatedVersion })}</NoteRow>}
      {error && <NoteRow tone="danger">{error}</NoteRow>}
      <WindowPresence>{open && (
        <CustomPicker key="custom-picker"
          instance={instance}
          cliDefault={instance.cliDefault}
          onClose={() => setOpen(false)}
          onSaved={refreshInstances}
        />
      )}</WindowPresence>
    </Card>
  );
}
