import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { pathOnDevice } from "@/lib/on-device";
import type { WorkspaceBackupSummary } from "../../../../../packages/shared/workspace-backup";
import type { WorkspaceBackupClientState } from "../../../../../packages/shared/workspace-backup-client";
import { sendTo, useChanges } from "./changes";
import { makeOnlyDue, useKeptAnswers } from "./kept-answers";
import type { Read } from "./read";
import { useAskedDevice, useRead, type Shown } from "./use-read";

interface BackupStatus { busy: boolean; pendingRestore?: boolean }

const PREFIX = "/api/workspace-backup";
const ANOTHER_WINDOW_STARTS_ONE_WITHOUT_EVENT_MS = 60_000;

const STATUS: Read<BackupStatus> = {
  path: `${PREFIX}/status`,
  due: { afterMs: ANOTHER_WINDOW_STARTS_ONE_WITHOUT_EVENT_MS },
  answer: (body) => {
    const status = body as BackupStatus;
    if (typeof status.busy !== "boolean") throw new Error("Invalid backup status");
    return status;
  },
  whileRunning: { isRunning: ({ busy, pendingRestore }) => busy && !pendingRestore, askEveryMs: 1_500 },
};

export interface MadeBackup { url: string; filename: string }
export interface CheckedBackup { id: string; summary: WorkspaceBackupSummary }

export interface Backups {
  status: Shown<BackupStatus>;
  make(password: string, clientState: WorkspaceBackupClientState): Promise<MadeBackup>;
  upload(file: File): Promise<string>;
  check(uploadId: string, password: string): Promise<CheckedBackup>;
  restore(id: string): Promise<unknown>;
}

export function useBackups(): Backups {
  const device = useAskedDevice(), answers = useKeptAnswers();
  const makingServerBusy = async <Reply>(work: Promise<Reply>): Promise<Reply> => {
    void makeOnlyDue(answers, STATUS);
    try { return await work; } finally { void makeOnlyDue(answers, STATUS); }
  };
  const { saveForReply } = useChanges(STATUS, "only this read");
  return {
    status: useRead(STATUS),
    make: async (password, clientState) => {
      const { id, filename } = await makingServerBusy(sendTo<{ id: string; filename: string }>(device, { path: `${PREFIX}/export`, method: "POST", body: { password, clientState } }));
      const path = `${PREFIX}/download/${encodeURIComponent(id)}`;
      return { url: device === THIS_DEVICE ? path : pathOnDevice(path, device), filename };
    },
    upload: async (file) => (await apiOf(device)<{ id: string }>(`${PREFIX}/upload`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: file })).id,
    check: (uploadId, password) => makingServerBusy(sendTo<CheckedBackup>(device, { path: `${PREFIX}/preview`, method: "POST", body: { id: uploadId, password } })),
    restore: (id) => saveForReply({
      of: "restore", path: `${PREFIX}/restore`, method: "POST", body: { id, confirmation: "REPLACE" },
      applied: (status) => ({ ...status, pendingRestore: true }),
    }),
  };
}
