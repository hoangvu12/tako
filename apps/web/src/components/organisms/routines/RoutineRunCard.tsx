import { ArrowRight } from "@/icons";

import { cn } from "@/lib/cn";
import { routineDateTime } from "@/lib/routine-display";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { RoutineRunCardData } from "../../../../../../packages/shared/routine-run";
import { openThread, useStore, type Message } from "@/state/store";
import { Button } from "@/components/atoms/Button";
import { FoldedWords } from "@/components/molecules/Fold";

const DETAIL_LIMIT = 280;

const GOAL_COPY = {
  completed: { label: "routineRun.status.completed", tone: "text-ink-secondary" },
  "needs-input": { label: "routineRun.status.needsInput", tone: "text-warning" },
  blocked: { label: "routineRun.status.blocked", tone: "text-danger" },
  "limit-reached": { label: "routineRun.status.limitReached", tone: "text-warning" },
  stopped: { label: "routineRun.status.stopped", tone: "text-ink-secondary" },
  failed: { label: "routineRun.status.failed", tone: "text-danger" },
} satisfies Record<
  NonNullable<RoutineRunCardData["goalStatus"]>,
  { label: LocaleKey; tone: string }
>;

function compactDetail(value: string | undefined): string {
  const clean = value?.replace(/\s+/g, " ").trim() ?? "";
  return clean.length > DETAIL_LIMIT ? `${clean.slice(0, DETAIL_LIMIT - 1).trimEnd()}…` : clean;
}

export function hasRoutineExecutionTask(
  tasks: ReadonlyArray<{ threadId: string }> | undefined,
  executionThreadId: string | undefined,
): executionThreadId is string {
  return Boolean(
    executionThreadId && tasks?.some((task) => task.threadId === executionThreadId),
  );
}

export function RoutineRunCard({
  message,
  onOpen,
}: {
  message: Message;
  onOpen?: () => void;
}) {
  const run = message.routineRun;
  if (!run?.goalStatus) return null;
  const copy = GOAL_COPY[run.goalStatus];
  const detail = compactDetail(
    run.status === "failed" || run.status === "missed"
      ? (run.error ?? run.summary)
      : (run.summary ?? run.error),
  );
  const actionLabel = t(run.goalStatus === "needs-input" ? "routineRun.review" : "routineRun.openRun");
  const statusLabel = t(copy.label);

  return (
    <section
      aria-label={t("routineRun.aria", { name: run.routineName, status: statusLabel })}
      className="w-full max-w-[680px] rounded-xl border border-transparent bg-card px-4 py-3"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h3 className="truncate text-body font-semibold text-ink">{run.routineName}</h3>
            <span aria-live="polite" className={cn("inline-flex items-center gap-1 text-small font-semibold", copy.tone)}>
              {statusLabel}
            </span>
          </div>
          <time dateTime={new Date(run.scheduledFor ?? message.at).toISOString()} className="mt-0.5 block text-small text-ink-secondary">
            {routineDateTime(run.scheduledFor ?? message.at)}
          </time>
          {detail && <p className="mt-1.5 text-label leading-relaxed text-ink-secondary">{detail}</p>}
          {run.status === "completed" && run.summary && run.summary.length > DETAIL_LIMIT && (
            <div className="mt-2">
              <FoldedWords label={t("routines.results.showReport")}>
                <p className="mt-2 whitespace-pre-wrap text-small leading-relaxed text-ink-secondary">{run.summary}</p>
              </FoldedWords>
            </div>
          )}
        </div>
        {onOpen && run.executionThreadId && (
          <Button size="row" look={run.goalStatus === "needs-input" ? "secondary" : "quiet"}
            onClick={onOpen}
            aria-label={t("routineRun.openRunFor", { action: actionLabel, name: run.routineName })}
          >
            <span className="inline-flex items-center gap-1">{actionLabel}<ArrowRight aria-hidden="true" size={13} /></span>
          </Button>
        )}
      </div>
    </section>
  );
}

export function RoutineRunRow({ message, botId }: { message: Message; botId: string }) {
  const { state, dispatch } = useStore();
  const executionThreadId = message.routineRun?.executionThreadId;
  const canOpen = executionThreadId && state.bots.some((candidate) =>
    candidate.threadId === executionThreadId || hasRoutineExecutionTask(candidate.tasks, executionThreadId)
  );
  return (
    <RoutineRunCard
      message={message}
      onOpen={canOpen && executionThreadId
        ? () => openThread(dispatch, { botId, threadId: executionThreadId }, state)
        : undefined}
    />
  );
}
