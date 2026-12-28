import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/state/api";
import { useOtherDevice } from "@/lib/other-device";
import { t } from "@/lib/i18n";
import { applyWorkspaceClientState, WORKSPACE_RESTORE_MARKER } from "@/lib/workspace-backup-client";
import { Button } from "@/components/atoms/Button";
import { friendlyError } from "@/lib/plain-error";
import { savedHere } from "@/lib/saved";

type RestoreStatus = { pendingRestore?: boolean; lastRestoreId?: string };

export function WorkspaceBackupRestartNotice({ onRetry }: { onRetry?: () => void } = {}) {
  const [restarting, setRestarting] = useState(false);
  const [error, setError] = useState(false);
  const lock = useRef(false);
  const elsewhere = useOtherDevice() !== null;
  const relaunch = typeof window !== "undefined" && !elsewhere ? window.takoDesktop?.relaunch : undefined;
  const restart = async () => {
    if (!relaunch || lock.current) return;
    lock.current = true; setRestarting(true); setError(false);
    if (await relaunch().catch(() => false)) return;
    lock.current = false; setRestarting(false); setError(true);
  };
  return <div role="status" className="flex max-w-lg flex-col gap-2.5 text-[13px] leading-[18px]">
    <p>{t(relaunch ? "backup.restartDesktop" : "backup.restart")}</p>
    {relaunch && <Button look="primary" className="self-start" busy={restarting} busyLabel={t("settings.updates.restartingShort")} onClick={() => void restart()}>{t("backup.restartAction")}</Button>}
    {!relaunch && onRetry && <Button className="self-start" onClick={onRetry}>{t("connectors.action.retry")}</Button>}
    {error && <p role="alert" className="text-[13px] text-danger">{t("backup.restartFailed")}</p>}
  </div>;
}

function pendingRestoreId(): string | null {
  try { return savedHere().getItem(WORKSPACE_RESTORE_MARKER); } catch { return null; }
}

export function WorkspaceBackupRecovery({ children }: { children: ReactNode }) {
  const [restoreId] = useState(pendingRestoreId);
  const [ready, setReady] = useState(!restoreId);
  const [error, setError] = useState<string | null>(null);
  const [restartRequired, setRestartRequired] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!restoreId) return;
    let alive = true;
    setError(null);
    void (async () => {
      const status: RestoreStatus = await api("/api/workspace-backup/status");
      if (!alive) return;
      if (status.pendingRestore) { setRestartRequired(true); return; }
      if (status.lastRestoreId !== restoreId) {
        savedHere().removeItem(WORKSPACE_RESTORE_MARKER);
        setReady(true);
        return;
      }
      const result = await api("/api/workspace-backup/client-state", { method: "POST", body: JSON.stringify({ restoreId }) });
      if (!alive) return;
      applyWorkspaceClientState(result.clientState);
      savedHere().removeItem(WORKSPACE_RESTORE_MARKER);
      window.location.reload();
    })().catch((cause) => { if (alive) setError(friendlyError(cause)); });
    return () => { alive = false; };
  }, [restoreId, attempt]);
  if (ready) return children;
  const continueWithoutDrafts = () => {
    try {
      savedHere().removeItem(WORKSPACE_RESTORE_MARKER);
      window.location.reload();
    } catch (cause) { setError(friendlyError(cause)); }
  };
  return <main className="flex h-dvh flex-col items-center justify-center gap-4 bg-app p-6 text-ink">
    {restartRequired ? <WorkspaceBackupRestartNotice onRetry={() => { setRestartRequired(false); setAttempt((value) => value + 1); }} /> : <p className="max-w-lg text-[14px]">{t("backup.recovering")}</p>}
    {error && <p role="alert" className="max-w-lg break-words text-[13px] text-danger">{error}</p>}
    {error && <Button look="primary" onClick={() => { setRestartRequired(false); setAttempt((value) => value + 1); }}>{t("connectors.action.retry")}</Button>}
    {error && <>
      <p className="max-w-lg text-[13px] text-ink-secondary">{t("backup.skipDraftsHint")}</p>
      <Button onClick={continueWithoutDrafts}>{t("backup.skipDrafts")}</Button>
    </>}
  </main>;
}
