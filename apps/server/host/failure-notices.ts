import { IncidentLedger, incidentChip, type Incident, type IncidentKind } from "../incidents.ts";
import { buildNotification, type Notification } from "../notify.ts";
import { redactSecretsInText } from "../redact.ts";
import type { BotRecord, Store } from "../store.ts";

export interface FailureNoticeDeps {
  store: Pick<Store, "taskByThread">;
  notify(notification: Notification | null): void;
  /** Security invariant: a read-and-draft run's prompt and reply carry mail and invite text, so its failures stay quiet. */
  quietThread?(botId: string, threadId: string): boolean;
  threadLanguage?(threadId: string): string | undefined;
}

export function createFailureNotices(deps: FailureNoticeDeps) {
  const { store } = deps;
  const ledger = new IncidentLedger();

  function reportIncident(input: { kind: IncidentKind; bot: BotRecord; threadId: string; detail: string; notified?: boolean }): void {
    const { bot, threadId } = input;
    if (deps.quietThread?.(bot.id, threadId)) return;
    if (ledger.note(threadId).muted) return;
    if (input.notified || input.kind === "could-not-start" || input.kind === "routine-failed") return;
    const task = store.taskByThread(bot.id, threadId);
    const incident: Incident = { kind: input.kind, bot, threadId, title: task?.title ?? null, detail: redactSecretsInText(input.detail) };
    deps.notify(buildNotification("incident", bot, threadId, incidentChip(incident, deps.threadLanguage?.(threadId)), {
      avatarUrl: bot.avatarUrl,
    }));
  }

  return { reportIncident };
}
