import { useState } from "react";
import { Download } from "@/icons";
import { type InstanceInfo, useStore } from "@/state/store";
import { useAiAppActions } from "@/state/server-data/ai-apps";
import { t } from "@/lib/i18n";
import { downloadMegabytes } from "@/lib/download-size";
import { installFailedText, installReasonOf } from "@/lib/install-failure";
import { AppCopyNotice } from "./EngineAppCopy";
import { noteAppCopySwitch } from "@/state/engine-install";
import { Button } from "@/components/atoms/Button";
import { CopyRow, ItemRow, NoteRow, rowCls } from "@/components/molecules/Row";

export function ServerEngineInstall({ instance, mode, rows }: { instance: InstanceInfo; mode: "install" | "update"; rows?: { title: string; hint: string } }) {
  const { install } = useAiAppActions();
  const { dispatch, refreshModels } = useStore();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const standalone = instance.install?.server?.standalone;

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setDone(false);
    setError(null);
    try {
      const { instances, usingAppCopy } = await install(instance.instanceId);
      noteAppCopySwitch(instance.instanceId, usingAppCopy === true);
      const installed = instances?.find((candidate) => candidate.instanceId === instance.instanceId);
      if (instances) dispatch({ type: "instances", instances });
      if (installed?.snapshot.state !== "available") throw new Error("not available after install");
      setDone(true);
      await refreshModels(instance.instanceId).catch(() => {});
    } catch (cause) {
      setError(installFailedText(installReasonOf(cause), instance.displayName));
    } finally {
      setBusy(false);
    }
  };

  const label = error ? t("common.tryAgain")
      : t(mode === "update" ? "engineSetup.serverUpdate" : "engineSetup.serverInstall", { name: instance.displayName });

  if (rows) {
    return (
      <>
        <ItemRow title={rows.title} hint={rows.hint} tone="warn">
          <Button size="row" busy={busy} onClick={() => void run()}>{label}</Button>
        </ItemRow>
        {busy && <NoteRow><span role="status">{t("engineSetup.serverInstalling")}</span></NoteRow>}
        {done && !busy && <NoteRow>{t("engineSetup.installVerified")}</NoteRow>}
        {!busy && <AppCopyNotice instance={instance} className={rowCls} />}
        {error && <NoteRow tone="danger">{error}</NoteRow>}
      </>
    );
  }

  return (
    <div className="mt-3 space-y-2">
      <Button look="primary" icon={<Download />} busy={busy} busyLabel={t("engineSetup.serverInstalling")}
        onClick={() => void run()} className="w-full">
        {label}
      </Button>
      {standalone && mode === "install" && !busy && !done && (
        <p className="text-center text-note text-ink-tertiary">
          {t("engineSetup.standaloneDownloadNote", { mb: downloadMegabytes(standalone.downloadBytes) })}
        </p>
      )}
      {done && !busy && <p role="status" className="text-center text-note text-success">{t("engineSetup.installVerified")}</p>}
      {!busy && <AppCopyNotice instance={instance} />}
      {error && <p role="alert" className="text-center text-small leading-relaxed text-danger">{error}</p>}
    </div>
  );
}

export function EngineUpdateNotice({ update, instance }: { update: NonNullable<InstanceInfo["snapshot"]["update"]>; instance: InstanceInfo }) {
  return (
    <div data-engine-update-notice="" className="contents">
      {instance.install?.server
        ? <ServerEngineInstall instance={instance} mode="update" rows={{ title: update.title, hint: update.message }} />
        : <>
          <ItemRow title={update.title} hint={update.message} tone="warn" />
          <CopyRow title={t("engineSetup.openUpdate")} text={update.command} copyLabel={t("engineSetup.copyCommand")} />
        </>}
    </div>
  );
}

export function EngineWarningNotice({ warning }: { warning: NonNullable<InstanceInfo["snapshot"]["warning"]> }) {
  return <div data-engine-warning-notice="" className="contents"><ItemRow title={warning.title} hint={warning.message} tone="warn" /></div>;
}
