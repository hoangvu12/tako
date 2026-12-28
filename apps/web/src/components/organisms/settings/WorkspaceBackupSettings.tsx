import { useEffect, useRef, useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import type { WorkspaceBackupSummary } from "../../../../../../packages/shared/workspace-backup";
import { useBackups, type CheckedBackup, type MadeBackup } from "@/state/server-data/backups";
import { useOtherDevice } from "@/lib/other-device";
import { t } from "@/lib/i18n";
import { collectWorkspaceClientState, WORKSPACE_RESTORE_MARKER } from "@/lib/workspace-backup-client";
import { Card as RowsCard, CardLabel } from "@/components/molecules/RowGroup";
import { FormDialog, FormField } from "@/components/molecules/FormDialog";
import { ItemRow, NavRow, NoteRow, rowCls } from "@/components/molecules/Row";
import { Button } from "@/components/atoms/Button";
import { TextField } from "@/components/atoms/TextField";
import { WorkspaceBackupRestartNotice } from "./WorkspaceBackupRecovery";
import { formatBytes } from "@/lib/format-bytes";
import { friendlyError } from "@/lib/plain-error";
import { savedHere } from "@/lib/saved";
import { LoadFailed, NotRefreshed } from "@/components/molecules/LoadFailed";

const validPassword = (value: string) => value.length >= 12 && value.length <= 1024;

function save({ url, filename }: MadeBackup): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
}

function WorkspaceBackupSummaryView({ summary }: { summary: WorkspaceBackupSummary }) {
  const facts: Array<[string, string | number]> = [
    [t("backup.date"), new Date(summary.createdAt).toLocaleString()],
    [t("backup.version"), summary.appVersion],
    [t("backup.bots"), summary.bots],
    [t("backup.threads"), summary.threads],
    [t("backup.messages"), summary.messages],
    [t("backup.files"), summary.files],
    [t("backup.bytes"), formatBytes(summary.bytes)],
  ];
  return <section aria-label={t("backup.preview")} className="flex flex-col">
    <CardLabel>{t("backup.preview")}</CardLabel>
    {facts.map(([label, value]) => <ItemRow key={label} title={label} value={String(value)} />)}
    {summary.warnings.map((warning, index) => <NoteRow key={`w${index}`} tone="warn">{warning}</NoteRow>)}
    {summary.exclusions.length > 0 && <ItemRow title={t("backup.exclusions")} hint={summary.exclusions.join(" · ")} />}
  </section>;
}

export function WorkspaceBackupSettings() {
  const elsewhere = useOtherDevice() !== null;
  const { status, make, upload, check, restore } = useBackups();
  const [busy, setBusy] = useState<"export" | "preview" | "restore" | null>(null);
  const lock = useRef(false);
  const alive = useRef(true);
  const importRun = useRef(0);
  const filePicker = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportPassword, setExportPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [importPassword, setImportPassword] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploadedId, setUploadedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<CheckedBackup | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [download, setDownload] = useState<MadeBackup | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const isFree = status.value !== null && !status.value.busy && !status.value.pendingRestore;
  const perform = async (operation: NonNullable<typeof busy>, work: () => Promise<void>, wanted = () => true) => {
    if (lock.current || !isFree) return;
    lock.current = true;
    setBusy(operation);
    setError(null);
    await work()
      .catch((cause: unknown) => { if (alive.current && wanted()) setError(friendlyError(cause)); })
      .finally(() => { lock.current = false; if (alive.current) setBusy(null); });
  };

  const exportBackup = () => perform("export", async () => {
    if (!validPassword(exportPassword) || exportPassword !== confirmPassword) return;
    const made = await make(exportPassword, collectWorkspaceClientState());
    if (!alive.current) return;
    setExportPassword(""); setConfirmPassword(""); setExportOpen(false);
    setDownload(made);
    save(made);
  });

  const previewBackup = () => {
    const mine = importRun.current;
    const open = () => alive.current && importRun.current === mine;
    return perform("preview", () => checkImport(open), open);
  };
  const checkImport = async (open: () => boolean) => {
    if (!file || !importPassword) return;
    setPreview(null);
    setConfirmation("");
    let id = uploadedId;
    if (!id) {
      id = await upload(file);
      if (!open()) return;
      setUploadedId(id);
    }
    const result = await check(id, importPassword).catch((cause: unknown) => {
      if (cause instanceof Error && "status" in cause && cause.status === 404 && open()) setUploadedId(null);
      throw cause;
    });
    if (open()) { setPreview(result); setUploadedId(null); setImportPassword(""); }
  };

  const restoreBackup = () => perform("restore", async () => {
    if (!preview || confirmation !== "REPLACE") return;
    if (!elsewhere) savedHere().setItem(WORKSPACE_RESTORE_MARKER, preview.id);
    try {
      await restore(preview.id);
    } catch (cause) {
      if (cause instanceof Error && "status" in cause && cause.status === 404 && alive.current) {
        setPreview(null); setUploadedId(null); setConfirmation("");
      }
      throw cause;
    }
    if (alive.current) { setPreview(null); setConfirmation(""); }
  });

  const disabled = busy !== null || !isFree;
  const exportReady = validPassword(exportPassword) && exportPassword === confirmPassword;
  const closeImport = () => { importRun.current += 1; setFile(null); setUploadedId(null); setPreview(null); setConfirmation(""); setImportPassword(""); setError(null); };
  return <>
    {status.value?.pendingRestore ? <RowsCard data-settings-block="workspace-backup"><div className="px-2 py-1.5 text-label"><WorkspaceBackupRestartNotice /></div></RowsCard> : <>
      <RowsCard data-settings-block="workspace-backup">
        <ItemRow title={t("settings.w6c.backup.exportTitle")} hint={t("settings.w6c.backup.exportHint")}>
          <Button size="row" disabled={disabled} onClick={() => { setError(null); setExportOpen(true); }}>{t("backup.export")}</Button>
        </ItemRow>
        {download && <NavRow external title={t("backup.downloadAgain", { filename: download.filename })} onClick={() => save(download)} />}
        <ItemRow title={t("backup.import")} hint={t("settings.s2.backup.importHint")}>
          <Button size="row" disabled={disabled} onClick={() => filePicker.current?.click()}>{t("settings.s2.backup.chooseFile")}</Button>
          <input ref={filePicker} type="file" accept=".takobackup" hidden disabled={disabled}
            onChange={(event) => { setFile(event.target.files?.[0] ?? null); setUploadedId(null); setPreview(null); setConfirmation(""); setImportPassword(""); setError(null); }} />
        </ItemRow>
        {status.value?.busy && busy === null && <NoteRow>{t("backup.serverBusy")}</NoteRow>}
        {status.failed && (status.value ? <div className={rowCls}><NotRefreshed of={status} /></div>
          : <LoadFailed askAgain={status.askAgain}>{friendlyError(status.whyFailed)}</LoadFailed>)}
        {error && !exportOpen && !file && <NoteRow tone="danger">{error}</NoteRow>}
      </RowsCard>
      <WindowPresence>{exportOpen && <FormDialog key="backup-export" data-panel-modal="backup-export" title={t("backup.export")} description={t("backup.passwordHint")}
        saveLabel={t("settings.w6c.backup.exportTitle")} busyLabel={t("backup.exporting")} canSave={isFree && exportReady} busy={busy !== null} error={error ?? undefined}
        onSave={exportBackup} onClose={() => { setExportOpen(false); setExportPassword(""); setConfirmPassword(""); }}>
        <FormField label={t("backup.exportPassword")}>
          <TextField type="password" autoFocus autoComplete="new-password" minLength={12} maxLength={1024} required disabled={disabled} placeholder={t("settings.w6c.backup.passwordPlaceholder")} value={exportPassword} onValueChange={setExportPassword} />
        </FormField>
        <FormField label={t("backup.confirmPassword")}>
          <TextField type="password" autoComplete="new-password" minLength={12} maxLength={1024} required disabled={disabled} value={confirmPassword} onValueChange={setConfirmPassword} />
        </FormField>
      </FormDialog>}</WindowPresence>
      <WindowPresence>{file && !preview && <FormDialog key="backup-import" data-panel-modal="backup-import" title={t("backup.import")} description={file.name}
        saveLabel={t("backup.validate")} busyLabel={t("backup.validating")} canSave={isFree && Boolean(importPassword)} busy={busy !== null} error={error ?? undefined}
        onSave={previewBackup} onClose={closeImport}>
        <FormField label={t("backup.importPassword")}>
          <TextField type="password" autoFocus autoComplete="off" maxLength={1024} required disabled={disabled} value={importPassword} onValueChange={setImportPassword} />
        </FormField>
      </FormDialog>}</WindowPresence>
      <WindowPresence>{preview && <FormDialog key="backup-restore" data-panel-modal="backup-restore" title={t("backup.preview")} description={t("backup.replaceWarning")}
        saveLabel={t("backup.replace")} busyLabel={t("backup.restoring")} canSave={isFree && confirmation === "REPLACE"} busy={busy !== null} error={error ?? undefined}
        onSave={restoreBackup} onClose={closeImport}>
        <WorkspaceBackupSummaryView summary={preview.summary} />
        <NoteRow tone="danger">{t("backup.trustWarning")}</NoteRow>
        <FormField label={t("backup.confirmReplace")}>
          <TextField value={confirmation} autoComplete="off" spellCheck={false} disabled={disabled} onValueChange={setConfirmation} />
        </FormField>
      </FormDialog>}</WindowPresence>
    </>}
  </>;
}
