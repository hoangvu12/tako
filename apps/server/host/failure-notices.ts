import { betweenBots } from "../../../packages/shared/wire.ts";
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
  /** Security invariant: a read-and-draft run's prompt and reply carry mail and invite text, so its failures stay quiet. */
  quietThread?(botId: string, threadId: string): boolean;
  threadLanguage?(threadId: string): string | undefined;
}

export function createFailureNotices(deps: FailureNoticeDeps) {
  const { store } = deps;
  const ledger = new IncidentLedger();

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

  async function retryThread(input: { chief: BotRecord; bot: BotRecord; threadId: string; unattended: boolean; readOnly: boolean; note?: string }): Promise<void> {
    const refused = retryRefusal(input.bot.id, input.threadId);
    if (refused) throw new Error(refused);
    const chief = peerName(input.chief.name);
    const lead = `${RETRY_LEAD}${chief}, your Chief of Staff, after this thread's last run stopped.${input.note ? ` Note from ${chief}: ${quoteInNote(input.note, 300)}` : ""}`;
    await deps.startTurn(input.bot.id, `${lead} Continue the request above from where it stopped and finish it. If the same problem comes back, say exactly what is blocking and stop.]`,
      { threadId: input.threadId, unattended: input.unattended, peerAsk: { botId: input.chief.id, name: input.chief.name, ...(input.unattended ? { unattended: true } : {}), ...(input.readOnly ? { readOnly: true as const } : {}) } });
  }

  function reportIncident(input: { kind: IncidentKind; bot: BotRecord; threadId: string; detail: string; notified?: boolean }): void {
    const { bot, threadId } = input;
    if (deps.quietThread?.(bot.id, threadId)) return;
    if (deps.worksForBot(threadId)) return;
    if (ledger.note(threadId).muted) return;
    if (input.notified || input.kind === "could-not-start" || input.kind === "routine-failed") return;
    const task = store.taskByThread(bot.id, threadId);
    const incident: Incident = { kind: input.kind, bot, threadId, title: task?.title ?? null, detail: redactSecretsInText(input.detail) };
    deps.notify(buildNotification("incident", bot, threadId, incidentChip(incident, deps.threadLanguage?.(threadId)), {
      avatarUrl: bot.avatarUrl,
    }));
  }

  return { reportIncident, retryRefusal, retryThread };
}
