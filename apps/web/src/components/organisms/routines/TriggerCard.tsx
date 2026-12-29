import { useState } from "react";
import { Undo2, Zap } from "@/icons";

import { automationFor, automationSentence, automationStatus, cardAutomation, firstRunLine, lastWhen, nextWhen, runLine } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { pausedLabel } from "@/lib/routine-display";
import { api, ApiError, useStore, type OptionCardData } from "@/state/store";
import { useAutomationActions } from "./actions";
import { useOtherDevice } from "@/lib/other-device";
import { friendlyError } from "@/lib/plain-error";
import { TextButton } from "@/components/atoms/TextButton";
import { Pressable } from "@/components/atoms/Pressable";
import { Problem } from "@/components/molecules/Problem";


export function TriggerCard({ card, threadId }: { card: OptionCardData; threadId?: string }) {
  const { state, dispatch } = useStore();
  const actions = useAutomationActions();
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<string>();
  const device = useOtherDevice();
  const ref = cardAutomation(card);
  if (!ref) return null;
  const automation = automationFor(ref, { routines: state.routines, webhooks: state.webhooks, runs: state.routineRuns, bots: state.bots });
  const fallbackName = card.routineRequest?.undo?.name ?? card.webhookRequest?.undo?.name ?? card.title;

  if (card.undone || !automation) {
    if (!card.undone && ref.kind === "schedule" && state.routinesLoadState === "loading") return null;
    const unread = device?.offline || state.routinesMissing.some(({ id }) => id === device?.id);
    return (
      <div data-trigger-card={ref.id} className="flex w-full max-w-[840px] items-center gap-2 text-label text-ink-tertiary">
        {card.undone ? <Undo2 size={13} /> : <Zap size={13} />}
        <span>{card.undone ? t("automations.card.removed") : unread ? fallbackName : `${t("automations.card.gone")} · ${fallbackName}`}</span>
      </div>
    );
  }

  const bot = state.bots.find((one) => one.id === automation.botId);
  const botName = bot?.name ?? t("routines.unavailableBot");
  const sentence = automationSentence(automation, botName);
  const status = automationStatus(automation);
  const last = automation.runs.find((run) => run.status !== "queued");
  const next = automation.nextRunAt != null ? nextWhen(automation.nextRunAt) : null;
  const lastRan = last && `${t("automations.card.lastRan", { when: lastWhen(last.startedAt ?? last.scheduledFor) })} ${runLine(last).mark} ${runLine(last).text}`;
  let line: string;
  if (status.state === "paused") line = pausedLabel(automation.id, bot);
  else if (status.state === "done") line = [t("automations.status.done"), lastRan].filter(Boolean).join(" · ");
  else if (status.state === "needs-you") line = t("automations.needsYou", { reason: status.reason ?? "" });
  else if (lastRan) line = [lastRan, next && t("automations.next", { when: next })].filter(Boolean).join(" · ");
  else line = firstRunLine(automation) ?? (next ? t("automations.card.next", { when: next }) : t("automations.notRunYet"));

  const undo = () => {
    if (!threadId || !card.requestId) return;
    setUndoing(true);
    setError(undefined);
    api(`/api/threads/${threadId}/undo`, { method: "POST", body: JSON.stringify({ requestId: card.requestId }) })
      .catch((failure: unknown) => setError(failure instanceof ApiError && failure.body?.code === "changed-since"
        ? t("automations.card.changedSince")
        : friendlyError(failure)))
      .finally(() => setUndoing(false));
  };
  const open = () => dispatch({ type: "openRoutine", routineId: automation.id, botId: automation.botId });

  return (
    <section data-trigger-card={automation.id} data-automation-status={status.state} aria-label={sentence} className="w-full max-w-[640px] rounded-xl border border-transparent bg-card px-3.5 py-2.5 text-label">
      <div className="flex items-start gap-2">
        <Zap size={14} className={cn("mt-0.5 shrink-0", status.state === "needs-you" ? "text-warning" : automation.enabled ? "text-accent" : "text-ink-tertiary")} />
        <Pressable onClick={open} className="min-w-0 text-start font-medium leading-snug text-ink ready:hover:text-accent-text">
          {t("automations.card.setUp", { sentence })}
        </Pressable>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-[22px] text-small">
        <span className={cn("min-w-0 flex-1 basis-48 truncate", status.state === "needs-you" ? "text-warning" : "text-ink-secondary")} title={line}>{line}</span>
        <span className="flex shrink-0 items-center gap-0.5 text-ink-secondary">
          {status.state !== "done" && <><TextButton size="small" disabled={Boolean(actions.busy) || bot?.hidden} onClick={() => void actions.toggle(automation)}>{automation.enabled ? t("automations.pause") : t("automations.resume")}</TextButton><span aria-hidden="true">·</span></>}
          <TextButton size="small" onClick={open}>{t("automations.edit")}</TextButton>
          {automation.kind === "webhook" && <><span aria-hidden="true">·</span><TextButton size="small" disabled={Boolean(actions.busy)} onClick={() => void actions.copyAddress(automation.id)}>{actions.copied === automation.id ? t("automations.address.copied") : t("automations.address.copy")}</TextButton></>}
          {threadId && card.requestId && <><span aria-hidden="true">·</span><TextButton size="small" look="accent" onClick={undo} busy={undoing}>{t("automations.card.undo")}</TextButton></>}
        </span>
      </div>
      <Problem at="inline" className="mt-1 pl-[22px]">{error ?? actions.error}</Problem>
    </section>
  );
}
