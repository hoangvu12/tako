import { betweenBots } from "../../../packages/shared/wire.ts";
import { memoryStopped } from "../engine-memory.ts";
import { IncidentLedger, incidentChip, RETRY_BLOCKED, RETRY_LEAD, type Incident, type IncidentKind } from "../incidents.ts";
import { buildNotification, type Notification } from "../notify.ts";
import { quoteInNote } from "../peer-provenance.ts";
import { peerName } from "../peer-roster.ts";
import { redactSecretsInText } from "../redact.ts";
import type { BotRecord, Message, Store } from "../store.ts";

type PeerAsk = NonNullable<Message["peerAsk"]>;

export interface FailureNoticeDeps {
  store: Pick<Store, "bot" | "taskByThread" | "activePath">;
  worksForBot(threadId: string): boolean;
  notify(notification: Notification | null): void;
  threadBusy(botId: string, threadId: string): boolean;
  startTurn(botId: string, text: string, opts: { threadId: string; unattended?: boolean; peerAsk: PeerAsk }): Promise<unknown>;
  threadSettling?(threadId: string): boolean;
  threadQueued?(botId: string, threadId: string): boolean;
  continueRequest?(botId: string, threadId: string, text: string): Promise<unknown>;
  /** Runs a retry after a run stopped for memory, MEMORY_RETRY_MS later by default, so the machine settles first. */
  later?(run: () => void, ms: number): void;
  /** Security invariant: a read-and-draft run's prompt and reply carry mail and invite text, so its failures stay quiet. */
  quietThread?(botId: string, threadId: string): boolean;
  threadLanguage?(threadId: string): string | undefined;
}

export const MEMORY_RETRY_MS = 30_000;
export const MEMORY_RETRY_TEXT = "[Tako app started this again by itself, once: the last run was stopped to free memory on this server. "
  + "Continue the request above from where it stopped and finish it. If the same problem comes back, say exactly what is blocking and stop.]";

export function createFailureNotices(deps: FailureNoticeDeps) {
  const { store } = deps;
  const ledger = new IncidentLedger();
  const later = deps.later ?? ((run: () => void, ms: number) => { setTimeout(run, ms).unref?.(); });
  const memoryRetries = new Map<string, string>();

  function retryForMemory(bot: BotRecord, threadId: string, tell: () => void): boolean {
    const continueRequest = deps.continueRequest;
    if (!continueRequest) return false;
    const asked = store.activePath(threadId).findLast((line) => line.role === "user")?.id ?? "";
    if (memoryRetries.get(threadId) === asked) { tell(); return true; }
    memoryRetries.set(threadId, asked);
    if (memoryRetries.size > 500) memoryRetries.delete(memoryRetries.keys().next().value!);
    const failedAt = Date.now();
    later(() => {
      if (!store.bot(bot.id) || !store.taskByThread(bot.id, threadId)) return;
      if (store.activePath(threadId).some((line) => line.role === "user" && line.at > failedAt)) return;
      if (deps.threadBusy(bot.id, threadId) || deps.threadQueued?.(bot.id, threadId)) return;
      continueRequest(bot.id, threadId, MEMORY_RETRY_TEXT).catch(tell);
    }, MEMORY_RETRY_MS);
    return true;
  }

  function retryRefusal(botId: string, threadId: string): string | null {
    const task = store.taskByThread(botId, threadId);
    if (task && betweenBots(task)) return "that is its chat with another bot: the bot that gave the job sends it again, with coordinate_bots and the job's id";
    const blocked = deps.threadBusy(botId, threadId) ? (deps.threadSettling?.(threadId) ? "settling" : "running")
      : deps.threadQueued?.(botId, threadId) ? "queued" : null;
    if (blocked) return RETRY_BLOCKED[blocked];
    const failedAt = ledger.lastAt(threadId);
    if (failedAt !== undefined && store.activePath(threadId).some((line) => line.turnSucceeded === true && line.at > failedAt)) {
      return "that thread has finished a run since it failed, so there is nothing to retry; read what it did before deciding anything else";
    }
    return null;
  }

  async function retryThread(input: { chief: BotRecord; bot: BotRecord; threadId: string; unattended: boolean; note?: string }): Promise<void> {
    const refused = retryRefusal(input.bot.id, input.threadId);
    if (refused) throw new Error(refused);
    const chief = peerName(input.chief.name);
    const lead = `${RETRY_LEAD}${chief}, your Chief of Staff, after this thread's last run stopped.${input.note ? ` Note from ${chief}: ${quoteInNote(input.note, 300)}` : ""}`;
    await deps.startTurn(input.bot.id, `${lead} Continue the request above from where it stopped and finish it. If the same problem comes back, say exactly what is blocking and stop.]`,
      { threadId: input.threadId, unattended: input.unattended, peerAsk: { botId: input.chief.id, name: input.chief.name, ...(input.unattended ? { unattended: true } : {}) } });
  }

  function reportIncident(input: { kind: IncidentKind; bot: BotRecord; threadId: string; detail: string; notified?: boolean }): void {
    const { bot, threadId } = input;
    if (deps.quietThread?.(bot.id, threadId)) return;
    if (deps.worksForBot(threadId)) return;
    const task = store.taskByThread(bot.id, threadId);
    const incident: Incident = { kind: input.kind, bot, threadId, title: task?.title ?? null, detail: redactSecretsInText(input.detail) };
    if (ledger.note(threadId).muted) return;
    const tell = (): void => {
      if (input.notified || input.kind === "could-not-start" || input.kind === "routine-failed") return;
      deps.notify(buildNotification("incident", bot, threadId, incidentChip(incident, deps.threadLanguage?.(threadId)), {
        avatarUrl: bot.avatarUrl,
      }));
    };
    if (input.kind === "failed" && memoryStopped(input.detail) && retryForMemory(bot, threadId, tell)) return;
    tell();
  }

  return { reportIncident, retryRefusal, retryThread };
}
