import { mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import type { SecretRequestCardData } from "../../../packages/shared/wire.ts";
import { writeFileAtomic } from "../atomic.ts";
import { localDay } from "../local-time.ts";
import { buildNoticeNotification, type Notification } from "../notify.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { Store } from "../store.ts";
import { createWorkspaceBackup, removeWorkspaceBackupJob, type WorkspaceBackupSummary } from "../workspace-backup.ts";

const DAY_MS = 24 * 60 * 60_000;
const TRY_EVERY_MS = 5_000;

interface Waiting { threadId: string; cardId: string; until: number }
interface Ready { threadId: string; messageId: string; id: string; path: string; name: string; bytes: number; keptUntil: number }
interface Saved { waiting?: Waiting; ready?: Ready }

export const backupFileName = ({ createdAt }: WorkspaceBackupSummary): string => `Tako-${localDay(Date.parse(createdAt))}.takobackup`;

export interface ChatBackupDeps {
  dataDir: string;
  appVersion: string;
  exclusive<T>(work: () => Promise<T>): Promise<T>;
  store: Pick<Store, "appendMessage" | "patchMessage" | "messagesFor" | "botByThread">;
  language(threadId: string): string | undefined;
  notify(notification: Notification): void;
}

export type ChatBackup = ReturnType<typeof createChatBackup>;

export function createChatBackup(deps: ChatBackupDeps) {
  const { dataDir, store } = deps;
  const folder = join(dataDir, ".backups");
  const file = join(folder, "chat-backup.json");
  let saved: Saved = {};
  try { saved = JSON.parse(readFileSync(file, "utf8")) as Saved; } catch {}
  let password = "";
  let making = false;
  let retry: ReturnType<typeof setInterval> | undefined;
  let removal: ReturnType<typeof setTimeout> | undefined;

  function save(next: Saved): void {
    saved = next;
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    writeFileAtomic(file, JSON.stringify(saved), { mode: 0o600 });
  }

  function markCard({ threadId, cardId }: Pick<Waiting, "threadId" | "cardId">, change: Partial<SecretRequestCardData>): void {
    const secret = store.messagesFor(threadId).find((message) => message.id === cardId)?.secret;
    if (secret) store.patchMessage(threadId, cardId, { secret: { ...secret, ...change } });
  }

  function stopWaiting(): void {
    clearInterval(retry);
    password = "";
    save({ ...saved, waiting: undefined });
  }

  function say(threadId: string, line: ServerLineKey, backup?: { id: string; name: string; bytes: number }) {
    const bot = store.botByThread(threadId);
    if (!bot) return undefined;
    const text = serverLine(deps.language(threadId), line);
    const message = store.appendMessage(threadId, { role: "bot", kind: "text", text, ...(backup ? { backup } : {}) });
    deps.notify(buildNoticeNotification(bot, threadId, text));
    return message;
  }

  function fail(waiting: Waiting, line: ServerLineKey): void {
    stopWaiting();
    markCard(waiting, { backup: "failed" });
    say(waiting.threadId, line);
  }

  function removeReady(): void {
    const { ready } = saved;
    if (!ready) return;
    clearTimeout(removal);
    removeWorkspaceBackupJob(dataDir, ready.id);
    save({ ...saved, ready: undefined });
    const backup = store.messagesFor(ready.threadId).find((message) => message.id === ready.messageId)?.backup;
    if (backup) store.patchMessage(ready.threadId, ready.messageId, { backup: { ...backup, gone: true } });
  }

  function removeWhenOver({ keptUntil }: Ready): void {
    removal = setTimeout(removeReady, Math.max(0, keptUntil - Date.now()));
    removal.unref();
  }

  async function tryNow(): Promise<void> {
    const { waiting } = saved;
    if (!waiting || making) return;
    if (Date.now() > waiting.until) return fail(waiting, "server.backup.busy");
    let quiet = false;
    making = true;
    try {
      const made = await deps.exclusive(() => {
        quiet = true;
        return createWorkspaceBackup(dataDir, { password, clientState: {}, appVersion: deps.appVersion });
      });
      stopWaiting();
      removeReady();
      markCard(waiting, { backup: "made" });
      const backup = { id: made.id, name: backupFileName(made.summary), bytes: statSync(made.path).size };
      const message = say(waiting.threadId, "server.backup.ready", backup);
      if (!message) return removeWorkspaceBackupJob(dataDir, made.id);
      const ready = { ...backup, path: made.path, threadId: waiting.threadId, messageId: message.id, keptUntil: Date.now() + DAY_MS };
      save({ ready });
      removeWhenOver(ready);
    } catch (error) {
      if (!quiet) return;
      console.warn(`chat backup: ${error instanceof Error ? error.message : String(error)}`);
      fail(waiting, "server.backup.failed");
    } finally {
      making = false;
    }
  }

  return {
    boot(): void {
      if (saved.waiting) fail(saved.waiting, "server.backup.restarted");
      if (saved.ready) removeWhenOver(saved.ready);
    },
    start(card: { threadId: string; cardId: string }, typed: string): void {
      if (saved.waiting) markCard(saved.waiting, { superseded: true });
      password = typed;
      save({ ...saved, waiting: { ...card, until: Date.now() + DAY_MS } });
      clearInterval(retry);
      retry = setInterval(() => void tryNow(), TRY_EVERY_MS);
      retry.unref();
    },
    cancel(card: { threadId: string; cardId: string }): void {
      if (saved.waiting?.cardId === card.cardId) stopWaiting();
      markCard(card, { backup: "cancelled" });
    },
    status: () => ({
      waitingUntil: saved.waiting ? new Date(saved.waiting.until).toISOString() : null,
      ready: saved.ready ? { name: saved.ready.name, bytes: saved.ready.bytes, keptUntil: new Date(saved.ready.keptUntil).toISOString() } : null,
    }),
    ready: (id: string) => (saved.ready?.id === id ? saved.ready : undefined),
  };
}
